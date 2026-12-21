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
#include <esp_task_wdt.h>
#include <Preferences.h>
#include "esp09_guard.h"
#include "esp09_ota.h"
#include <HTTPClient.h>
#include <PubSubClient.h>
#include <WiFi.h>
#include <WiFiClient.h>
#include <WiFiClientSecure.h>

#include <cstdio>
#include <cstring>

#include "flow.h"
#include "leak.h"
#include "network.h"

#if __has_include("secrets.h")
#include "secrets.h"
#else
#define WIFI_SSID ""
#define WIFI_PASSWORD ""
#define MQTT_BROKER "192.168.0.100"
#define MQTT_PORT 8883
#define MQTT_USER ""
#define MQTT_PASSWORD ""
#define MQTT_USE_TLS 1
#define MQTT_CA_CERT ""
#define MQTT_BENCH_PLAINTEXT_LOCAL 0
#define WHATSAPP_WEBHOOK_URL ""
#define WEBHOOK_CA_CERT ""
#define UNIT_NAME "Ap. 101"
#endif

// secrets.h antigo (sem os campos novos) continua compilando, mas o
// padrão é SEGURO: TLS ligado na 8883; sem CA/credencial o MQTT é
// recusado (fail-closed) e o alerta local continua. Configuração antiga
// em claro (1883 com credencial) também é recusada — ver secrets.h.example.
#ifndef MQTT_USE_TLS
#define MQTT_USE_TLS 1
#endif
#ifndef MQTT_CA_CERT
#define MQTT_CA_CERT ""
#endif
#ifndef MQTT_BENCH_PLAINTEXT_LOCAL
#define MQTT_BENCH_PLAINTEXT_LOCAL 0
#endif
#ifndef WEBHOOK_CA_CERT
#define WEBHOOK_CA_CERT ""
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
static constexpr const char* kMqttTopicStatus = "agua-justa/status";
// QoS declarado (A127, ESP-09): will em QoS 1
// (pelo menos uma vez); publish do PubSubClient é QoS 0 por limite da
// biblioteca, compensado pela telemetria periódica retida.
static constexpr uint8_t kMqttQosWill = 1;
static constexpr unsigned long kTelemetryIntervalMs = 60UL * 1000UL;

// ---- buzzer ----
static constexpr unsigned long kBuzzerRepeatMs = 30000UL;

static WiFiClient wifi_client;
static WiFiClientSecure wifi_client_secure;
static PubSubClient mqtt_client(wifi_client);
static bool mqtt_config_ok = false;
static bool webhook_config_ok = false;
static unsigned long next_wifi_attempt_ms = 0;
static unsigned long next_mqtt_attempt_ms = 0;
static unsigned long mqtt_backoff_ms = 15000UL;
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

// ---- Rede segura: MQTT só TLS 8883 com CA + credencial (ESP-09) ----
// Fail-closed: sem CA ou sem credencial por dispositivo, o MQTT é
// recusado no boot (alerta local continua) — senha e telemetria de
// consumo nunca viajam em claro. Texto claro na 1883 só na bancada
// local explícita, sem credencial e sem comando (network.h).
static bool ValidateNetworkConfig() {
  const MqttTransport transport = MqttTransportDecision(
      MQTT_USE_TLS != 0, MQTT_BENCH_PLAINTEXT_LOCAL != 0,
      MQTT_CA_CERT[0] != '\0', MQTT_USER[0] != '\0',
      MQTT_PASSWORD[0] != '\0', IsLanHost(MQTT_BROKER), MQTT_PORT);
  bool ok = MQTT_BROKER[0] != '\0' && transport != MqttTransport::kRefused;
  if (ok && transport == MqttTransport::kTls) {
    wifi_client_secure.setCACert(MQTT_CA_CERT);
    wifi_client_secure.setHandshakeTimeout(5);
    mqtt_client.setClient(wifi_client_secure);
  }
  if (ok && transport == MqttTransport::kBenchPlaintext) {
    Serial.println("agua-justa: BANCADA MQTT em texto claro (1883, sem credencial/comando) — modo inseguro, só para teste local.");
  }
  if (!ok && MQTT_BROKER[0] != '\0') {
    Serial.println("agua-justa: MQTT recusado — padrão seguro é TLS 8883 com MQTT_CA_CERT e MQTT_USER/MQTT_PASSWORD por dispositivo (sem setInsecure).");
  }
  mqtt_config_ok = ok;

  webhook_config_ok = false;
  if (WHATSAPP_WEBHOOK_URL[0] != '\0') {
    char host[128];
    const bool https = std::strncmp(WHATSAPP_WEBHOOK_URL, "https://", 8) == 0;
    const bool http = std::strncmp(WHATSAPP_WEBHOOK_URL, "http://", 7) == 0;
    if (https && WEBHOOK_CA_CERT[0] != '\0' && UrlHost(WHATSAPP_WEBHOOK_URL, host, sizeof(host))) {
      webhook_config_ok = true;
    } else if (http && UrlHost(WHATSAPP_WEBHOOK_URL, host, sizeof(host)) && IsLanHost(host)) {
      webhook_config_ok = true;
    } else {
      Serial.println("agua-justa: webhook recusado — https exige WEBHOOK_CA_CERT; http só na LAN.");
    }
  }
  return ok;
}

static void PublishTelemetry() {
  if (!mqtt_client.connected()) return;
  char unit[128];
  JsonEscape(UNIT_NAME, unit, sizeof(unit));
  char payload[320];
  std::snprintf(payload, sizeof(payload),
                "{\"unidade\":\"%s\",\"litros\":%.1f,\"m3\":%.3f,"
                "\"vazao_l_min\":%.2f,\"vazamento\":\"%s\"}",
                unit, meter.total_liters(), meter.total_m3(),
                meter.FlowRateLMin(millis()), LeakStateName(leak_detector.state()));
  mqtt_client.publish(kMqttTopicTelemetry, payload, true);
}

static void SendWhatsApp(const char* text) {
  // Sem gateway válido configurado, não há para onde enviar — o buzzer
  // local continua sendo o alerta. O texto nunca vai para o log serial.
  // Timeout curto (3 s): gateway lento não trava a detecção de vazamento.
  if (!webhook_config_ok || WiFi.status() != WL_CONNECTED) return;
  char escaped[1024];
  JsonEscape(text, escaped, sizeof(escaped));
  char body[sizeof(escaped) + 16];
  std::snprintf(body, sizeof(body), "{\"text\":\"%s\"}", escaped);
  HTTPClient http;
  http.setConnectTimeout(3000);
  http.setTimeout(3000);
  bool begun = false;
  if (std::strncmp(WHATSAPP_WEBHOOK_URL, "https://", 8) == 0) {
    WiFiClientSecure secure;
    secure.setCACert(WEBHOOK_CA_CERT);
    secure.setHandshakeTimeout(5);
    begun = http.begin(secure, WHATSAPP_WEBHOOK_URL);
    if (begun) {
      http.addHeader("Content-Type", "application/json");
      http.POST(reinterpret_cast<uint8_t*>(body), std::strlen(body));
    }
    http.end();
    return;
  }
  begun = http.begin(WHATSAPP_WEBHOOK_URL);
  if (begun) {
    http.addHeader("Content-Type", "application/json");
    http.POST(reinterpret_cast<uint8_t*>(body), std::strlen(body));
  }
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

static void ConnectNetwork() {
  // Máquina de estados com backoff: a rede NUNCA bloqueia a medição
  // (antes ConnectWifi travava o loop por até 15 s a cada telemetria
  // com Wi-Fi caído, atrasando detecção/buzzer). Wi-Fi: 1 tentativa a
  // cada 30 s. MQTT: 15 s dobrando até 60 s, socket com timeout curto.
  if (WIFI_SSID[0] == '\0') return;  // modo só local
  const unsigned long now = millis();
  if (WiFi.status() != WL_CONNECTED) {
    if (now < next_wifi_attempt_ms) return;
    next_wifi_attempt_ms = now + 30000UL;
    WiFi.mode(WIFI_STA);
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
    return;
  }
  if (!mqtt_config_ok || MQTT_BROKER[0] == '\0' || mqtt_client.connected()) return;
  if (now < next_mqtt_attempt_ms) return;
  mqtt_client.setServer(MQTT_BROKER, MQTT_PORT);
  mqtt_client.setSocketTimeout(2);
  char client_id[32];
  std::snprintf(client_id, sizeof(client_id), "agua-justa-%06X",
                static_cast<unsigned int>(ESP.getEfuseMac() & 0xFFFFFF));
  // LWT (A127, ESP-09): queda do aparelho vira "offline" retido no
  // broker; ao conectar, "online" retido substitui.
  const bool connected = MQTT_USER[0] != '\0'
      ? mqtt_client.connect(client_id, MQTT_USER, MQTT_PASSWORD,
                            kMqttTopicStatus, kMqttQosWill, true, "offline")
      : mqtt_client.connect(client_id, kMqttTopicStatus, kMqttQosWill,
                            true, "offline");
  if (connected) {
    mqtt_client.publish(kMqttTopicStatus, "online", true);
    mqtt_backoff_ms = 15000UL;
  } else {
    next_mqtt_attempt_ms = now + mqtt_backoff_ms;
    if (mqtt_backoff_ms < 60000UL) mqtt_backoff_ms *= 2;
  }
}

// ESP-09 (2026-12-21): sequencia monotonica de versao persistida em
// NVS (anti-rollback). Downgrade detectado na partida fica registrado
// e sinalizado; a recusa na instalacao exige OTA assinado A/B e
// secure boot em hardware, aberto nomeado em docs/ESPECIALISTAS.md.
// O alerta local nunca e desligado por isto: aparelho de seguranca
// mudo e pior que aparelho em versao antiga sinalizada.
static constexpr uint32_t kFirmwareSeqEsp09 = 2;
static bool g_downgrade_detectado_esp09 = false;
static void VerificarAntiRollbackEsp09() {
  Preferences prefs_esp09;
  prefs_esp09.begin("esp09", false);
  const uint32_t persistida = prefs_esp09.getUInt("fw_seq", 0);
  if (aguajusta::DecidirVersao(kFirmwareSeqEsp09, persistida) ==
      aguajusta::DecisaoVersao::kDowngradeRecusado) {
    g_downgrade_detectado_esp09 = true;
    Serial.println("ESP-09: downgrade recusado, sequencia persistida maior");
  }
  // A sequencia persistida so avanca na confirmacao de saude da
  // imagem (Esp09OtaSaudeTick no loop): imagem nova que nao
  // confirma retorna a anterior sem virar downgrade.
  prefs_esp09.end();
  Serial.printf("ESP-09: sequencia %u, downgrade detectado: %s\n",
                static_cast<unsigned>(kFirmwareSeqEsp09),
                g_downgrade_detectado_esp09 ? "sim" : "nao");
}

void setup() {
  // Watchdog de tarefa (ESP-09): loop travado por mais de 30 s
  // reinicia o aparelho em vez de congelar o alerta local.
#if defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 3
  esp_task_wdt_config_t wdt_cfg_esp09 = {.timeout_ms = 30000,
                                         .idle_core_mask = 0,
                                         .trigger_panic = true};
  esp_task_wdt_init(&wdt_cfg_esp09);
#else
  esp_task_wdt_init(30, true);
#endif
  esp_task_wdt_add(nullptr);
  VerificarAntiRollbackEsp09();
  Serial.begin(115200);
  pinMode(kPinFlow, INPUT_PULLUP);
  pinMode(kPinBuzzer, OUTPUT);
  pinMode(kPinLedGreen, OUTPUT);
  pinMode(kPinLedRed, OUTPUT);
  pinMode(kPinSilenceButton, INPUT_PULLUP);
  attachInterrupt(digitalPinToInterrupt(kPinFlow), OnFlowPulse, RISING);
  ValidateNetworkConfig();
}

void loop() {
  aguajusta::ota_aparelho::Esp09OtaSaudeTick(kFirmwareSeqEsp09);
  esp_task_wdt_reset();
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

  // Rede sem bloquear + telemetria periódica.
  ConnectNetwork();
  if (mqtt_client.connected()) mqtt_client.loop();
  if (now - last_telemetry_ms >= kTelemetryIntervalMs) {
    last_telemetry_ms = now;
    PublishTelemetry();
  }
  delay(50);
}
