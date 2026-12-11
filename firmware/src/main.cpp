// agua-justa — firmware ESP32.
//
// Mede o consumo de UMA unidade com sensor de fluxo YF-S201 (efeito
// Hall, pulsos), totaliza litros/m³, detecta vazamento por fluxo
// contínuo anômalo e publica telemetria por MQTT. O alerta de vazamento
// também toca o buzzer e acende o LED local — e, se houver gateway
// configurado, chega no WhatsApp do síndico.
//
// SEGURANÇA (ler antes de ligar):
// - Protótipo, NÃO é hidrômetro certificado nem substitui a medição da
//   concessionária. É um auxílio de rateio e alerta — a conta oficial
//   continua sendo a da companhia de saneamento.
// - A decisão de vazamento é LOCAL: se o Wi-Fi/MQTT cair, o buzzer e o
//   LED continuam funcionando. A rede só serve para telemetria e WhatsApp.
// - Fail-safe: sensor sem pulso plausível → estado FALHA, nunca falso
//   "sem vazamento" inventado; vazão acima do físico do sensor não soma
//   consumo (ver flow.h).
// - Nenhuma credencial no código: Wi-Fi, MQTT e o gateway do WhatsApp
//   vivem em secrets.h (gerado a partir de secrets.h.example, nunca
//   commitado). Sem secrets.h, o firmware compila com placeholders e só
//   funciona localmente (buzzer + LED).
// - O webhook do WhatsApp recebe só o texto do alerta — nunca dado
//   pessoal além do apelido da unidade configurado por você.
// - Sem NTP: a hora do dia para a janela da madrugada vem do uptime
//   (00:00 = boot). Com NTP, trocar por hora real — ver docs/calibracao.md.
//
// Pinos (ver docs/fiacao.md):
//   YF-S201 sinal -> GPIO 34 | Buzzer -> GPIO 25
//   LED verde -> GPIO 2 | LED vermelho -> GPIO 4 | Botão silenciar -> GPIO 0
#include <Arduino.h>
#include <HTTPClient.h>
#include <PubSubClient.h>
#include <WiFi.h>
#include <WiFiClient.h>

#include <cstdio>
#include <cstring>

#include "flow.h"
#include "leak.h"

#if __has_include("secrets.h")
#include "secrets.h"
#else
#define WIFI_SSID ""
#define WIFI_PASSWORD ""
#define MQTT_BROKER "192.168.0.100"
#define MQTT_PORT 1883
#define MQTT_USER ""
#define MQTT_PASSWORD ""
#define WHATSAPP_WEBHOOK_URL ""
#define UNIT_NAME "Ap. 101"
#endif

using namespace aguajusta;

// ---- pinos ----
static constexpr uint8_t kPinFlow = 34;
static constexpr uint8_t kPinBuzzer = 25;
static constexpr uint8_t kPinLedGreen = 2;
static constexpr uint8_t kPinLedRed = 4;
static constexpr uint8_t kPinSilenceButton = 0;

// ---- MQTT ----
static constexpr const char* kMqttTopicTelemetry = "agua-justa/telemetria";
static constexpr const char* kMqttTopicAlert = "agua-justa/alerta";
static constexpr unsigned long kTelemetryIntervalMs = 60UL * 1000UL;

// ---- buzzer ----
static constexpr unsigned long kBuzzerRepeatMs = 30000UL;

static WiFiClient wifi_client;
static PubSubClient mqtt_client(wifi_client);
static FlowMeter meter;
static LeakDetector leak_detector;
static volatile uint32_t pulse_count_isr = 0;
static bool silenced = false;
static unsigned long last_telemetry_ms = 0;
static unsigned long last_buzzer_ms = 0;
static unsigned long last_second_ms = 0;

static void IRAM_ATTR OnFlowPulse() { pulse_count_isr++; }

static void Beep(uint16_t freq_hz, uint16_t ms) {
  tone(kPinBuzzer, freq_hz, ms);
  delay(ms + 80);
}

static void BuzzerPattern(LeakState state) {
  if (silenced) return;
  switch (state) {
    case LeakState::kLeak:
      Beep(660, 180);
      Beep(660, 180);
      Beep(660, 180);
      break;
    case LeakState::kDrip:
      Beep(520, 180);
      Beep(520, 180);
      break;
    case LeakState::kNightLeak:
      Beep(520, 180);
      break;
    default:
      break;
  }
}

static void UpdateLeds(LeakState leak_state, MeterState meter_state) {
  const bool ok = leak_state == LeakState::kOk && meter_state == MeterState::kNormal;
  digitalWrite(kPinLedGreen, ok ? HIGH : LOW);
  digitalWrite(kPinLedRed, ok ? LOW : HIGH);
}

static const char* LeakStateName(LeakState state) {
  switch (state) {
    case LeakState::kLeak: return "vazamento";
    case LeakState::kDrip: return "gotejamento";
    case LeakState::kNightLeak: return "vazamento_madrugada";
    default: return "ok";
  }
}

static void PublishTelemetry() {
  if (!mqtt_client.connected()) return;
  char payload[192];
  std::snprintf(payload, sizeof(payload),
                "{\"unidade\":\"%s\",\"litros\":%.1f,\"m3\":%.3f,"
                "\"vazao_l_min\":%.2f,\"vazamento\":\"%s\"}",
                UNIT_NAME, meter.total_liters(), meter.total_m3(),
                meter.FlowRateLMin(millis()), LeakStateName(leak_detector.state()));
  mqtt_client.publish(kMqttTopicTelemetry, payload, true);
}

static void SendWhatsApp(const char* text) {
  // Sem gateway configurado, não há para onde enviar — o buzzer local
  // continua sendo o alerta. O texto nunca vai para o log serial.
  if (WHATSAPP_WEBHOOK_URL[0] == '\0' || WiFi.status() != WL_CONNECTED) return;
  HTTPClient http;
  http.begin(WHATSAPP_WEBHOOK_URL);
  http.addHeader("Content-Type", "application/json");
  char escaped[1024];
  size_t n = 0;
  for (size_t i = 0; text[i] != '\0' && n + 2 < sizeof(escaped); i++) {
    const char c = text[i];
    if (c == '\n') {
      escaped[n++] = '\\';
      escaped[n++] = 'n';
    } else if (c == '"' || c == '\\') {
      escaped[n++] = '\\';
      escaped[n++] = c;
    } else if (static_cast<unsigned char>(c) < 0x20) {
      continue;  // caractere de controle: descartar, nunca vazar
    } else {
      escaped[n++] = c;
    }
  }
  escaped[n] = '\0';
  char body[sizeof(escaped) + 16];
  std::snprintf(body, sizeof(body), "{\"text\":\"%s\"}", escaped);
  (void)http.POST(reinterpret_cast<uint8_t*>(body), std::strlen(body));
  http.end();
}

static void SendLeakAlert(LeakState state) {
  char message[512];
  const char* titulo = "VAZAMENTO SUSPEITO";
  if (state == LeakState::kDrip) titulo = "GOTEJAMENTO CONTINUO";
  if (state == LeakState::kNightLeak) titulo = "CONSUMO NA MADRUGADA";
  std::snprintf(message, sizeof(message),
                "AGUA JUSTA — %s\n"
                "Unidade %s: %.1f L acumulados, vazao %.2f L/min.\n"
                "Feche o registro e confira o hidrometro.",
                titulo, UNIT_NAME, meter.total_liters(), meter.FlowRateLMin(millis()));
  SendWhatsApp(message);
  if (mqtt_client.connected()) {
    char payload[96];
    std::snprintf(payload, sizeof(payload), "{\"evento\":\"vazamento\",\"estado\":\"%s\"}",
                  LeakStateName(state));
    mqtt_client.publish(kMqttTopicAlert, payload, true);
  }
}

static void ConnectWifi() {
  if (WIFI_SSID[0] == '\0') return;
  if (WiFi.status() == WL_CONNECTED) return;
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  unsigned long start = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - start < 15000) {
    delay(500);
  }
}

static void ConnectMqtt() {
  if (MQTT_BROKER[0] == '\0' || mqtt_client.connected()) return;
  if (WiFi.status() != WL_CONNECTED) return;
  mqtt_client.setServer(MQTT_BROKER, MQTT_PORT);
  char client_id[32];
  std::snprintf(client_id, sizeof(client_id), "agua-justa-%06X",
                static_cast<unsigned int>(ESP.getEfuseMac() & 0xFFFFFF));
  mqtt_client.connect(client_id, MQTT_USER, MQTT_PASSWORD);
}

void setup() {
  Serial.begin(115200);
  pinMode(kPinFlow, INPUT_PULLUP);
  pinMode(kPinBuzzer, OUTPUT);
  pinMode(kPinLedGreen, OUTPUT);
  pinMode(kPinLedRed, OUTPUT);
  pinMode(kPinSilenceButton, INPUT_PULLUP);
  attachInterrupt(digitalPinToInterrupt(kPinFlow), OnFlowPulse, RISING);
  ConnectWifi();
  ConnectMqtt();
}

void loop() {
  const unsigned long now = millis();

  // Botão silenciar (borda de descida, com debounce simples).
  static bool last_button = HIGH;
  const bool button = digitalRead(kPinSilenceButton);
  if (last_button == HIGH && button == LOW) {
    silenced = !silenced;
    delay(50);
  }
  last_button = button;

  // A cada 1 s: lê e zera o contador da ISR (os pulsos do segundo) e
  // alimenta medidor + detector de vazamento.
  if (now - last_second_ms >= 1000) {
    last_second_ms = now;
    uint32_t pulses_this_second;
    noInterrupts();
    pulses_this_second = pulse_count_isr;
    pulse_count_isr = 0;
    interrupts();
    meter.AddPulses(pulses_this_second, now, 1000);
    // Hora do dia aproximada (uptime; sem NTP, 00:00 = boot).
    const uint16_t minute_of_day = static_cast<uint16_t>((now / 60000UL) % (24UL * 60UL));
    const float flow = meter.FlowRateLMin(now);
    if (leak_detector.Feed(flow, minute_of_day, now)) {
      const LeakState state = leak_detector.state();
      UpdateLeds(state, meter.state());
      if (state != LeakState::kOk) {
        BuzzerPattern(state);
        last_buzzer_ms = now;
        SendLeakAlert(state);
      }
    }
    // Buzzer periódico em vazamento (lembrete, não só transição).
    if (!silenced && leak_detector.state() != LeakState::kOk &&
        now - last_buzzer_ms >= kBuzzerRepeatMs) {
      BuzzerPattern(leak_detector.state());
      last_buzzer_ms = now;
    }
  }

  // Telemetria periódica.
  if (now - last_telemetry_ms >= kTelemetryIntervalMs) {
    last_telemetry_ms = now;
    ConnectWifi();
    ConnectMqtt();
    if (mqtt_client.connected()) {
      mqtt_client.loop();
      PublishTelemetry();
    }
  }
  if (mqtt_client.connected()) mqtt_client.loop();
  delay(50);
}
