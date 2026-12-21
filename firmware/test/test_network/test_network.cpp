// Testes Unity da rede segura (firmware/src/network.h): transporte MQTT
// padrão seguro ESP-09 (TLS 8883 + CA + credencial, fail-closed; bancada
// 1883 explícita sem credencial/comando), host de URL sem userinfo e
// escape JSON do UNIT_NAME.
#include <unity.h>

#include <cstring>

#include "network.h"

using namespace aguajusta;

void setUp() {}
void tearDown() {}

void test_lan_hosts() {
  TEST_ASSERT_TRUE(IsLanHost("192.168.0.100"));
  TEST_ASSERT_TRUE(IsLanHost("10.0.0.5"));
  TEST_ASSERT_TRUE(IsLanHost("172.16.1.1"));
  TEST_ASSERT_TRUE(IsLanHost("172.31.255.1"));
  TEST_ASSERT_TRUE(IsLanHost("127.0.0.1"));
  TEST_ASSERT_TRUE(IsLanHost("broker.local"));
  TEST_ASSERT_FALSE(IsLanHost("8.8.8.8"));
  TEST_ASSERT_FALSE(IsLanHost("172.32.0.1"));
  TEST_ASSERT_FALSE(IsLanHost("192.169.0.1"));
  TEST_ASSERT_FALSE(IsLanHost("broker.example.com"));
  TEST_ASSERT_FALSE(IsLanHost("evil.local.example.com"));
  TEST_ASSERT_FALSE(IsLanHost("192.168.0.999"));
  TEST_ASSERT_FALSE(IsLanHost("192.168.0.1.evil.com"));
  TEST_ASSERT_FALSE(IsLanHost(""));
  // Regressão A69 (auditoria 14/12): prefixo/octal/localhost falso.
  TEST_ASSERT_TRUE(IsLanHost("localhost"));
  TEST_ASSERT_FALSE(IsLanHost("192.168.evil.example"));
  TEST_ASSERT_FALSE(IsLanHost("10.evil.example"));
  TEST_ASSERT_FALSE(IsLanHost("localhost.evil.example"));
  TEST_ASSERT_FALSE(IsLanHost("172.2.0.1"));
  TEST_ASSERT_FALSE(IsLanHost("172.200.0.1"));
  TEST_ASSERT_FALSE(IsLanHost("010.0.0.1"));
  TEST_ASSERT_FALSE(IsLanHost(".local"));
}

void test_url_host() {
  char host[128];
  TEST_ASSERT_TRUE(UrlHost("https://gateway.example.com/hook?x=1", host, sizeof(host)));
  TEST_ASSERT_EQUAL_STRING("gateway.example.com", host);
  TEST_ASSERT_TRUE(UrlHost("http://192.168.0.50:8080/hook", host, sizeof(host)));
  TEST_ASSERT_EQUAL_STRING("192.168.0.50", host);
  // Userinfo reprova: o host conferido tem que ser o host real.
  TEST_ASSERT_FALSE(UrlHost("https://bom.example" "@evil.example/hook", host, sizeof(host)));
  TEST_ASSERT_FALSE(UrlHost("gateway.example.com/hook", host, sizeof(host)));
  TEST_ASSERT_FALSE(UrlHost("https:///hook", host, sizeof(host)));
  // Userinfo depois da "porta": o trecho local é userinfo, host é remoto.
  TEST_ASSERT_FALSE(UrlHost("http://192.168.0.1:80" "@evil.example/hook", host, sizeof(host)));
  TEST_ASSERT_FALSE(UrlHost("http://usuario" ":senha@192.168.0.1/hook", host, sizeof(host)));
  TEST_ASSERT_FALSE(UrlHost("http://192.168.0.1:99999/hook", host, sizeof(host)));
}

void test_json_escape_unit_name() {
  char out[128];
  JsonEscape("Ap. \"101\"\\teste", out, sizeof(out));
  TEST_ASSERT_EQUAL_STRING("Ap. \\\"101\\\"\\\\teste", out);
  JsonEscape("linha\nnova\t", out, sizeof(out));
  TEST_ASSERT_EQUAL_STRING("linha\\u000anova\\u0009", out);
  JsonEscape("Ap. 101", out, sizeof(out));
  TEST_ASSERT_EQUAL_STRING("Ap. 101", out);
}

void test_mqtt_transporte_padrao_seguro() {
  // Padrão seguro: TLS 8883 + CA + credencial por dispositivo.
  TEST_ASSERT_TRUE(MqttTransportDecision(true, false, true, true, true, true, 8883) ==
                   MqttTransport::kTls);
  TEST_ASSERT_TRUE(MqttCommandAllowed(MqttTransport::kTls));
  // Fail-closed: sem CA, sem usuário, sem senha ou porta errada recusa.
  TEST_ASSERT_TRUE(MqttTransportDecision(true, false, false, true, true, true, 8883) ==
                   MqttTransport::kRefused);
  TEST_ASSERT_TRUE(MqttTransportDecision(true, false, true, false, true, true, 8883) ==
                   MqttTransport::kRefused);
  TEST_ASSERT_TRUE(MqttTransportDecision(true, false, true, true, false, true, 8883) ==
                   MqttTransport::kRefused);
  TEST_ASSERT_TRUE(MqttTransportDecision(true, false, true, true, true, true, 1883) ==
                   MqttTransport::kRefused);
  // Texto claro sem flag de bancada: recusado mesmo na LAN (era o padrão
  // antigo 1883 — falha ESP-09 de 18/12/2026).
  TEST_ASSERT_TRUE(MqttTransportDecision(false, false, false, true, true, true, 1883) ==
                   MqttTransport::kRefused);
  // Bancada explícita: só LAN, 1883, sem credencial — e nunca comando.
  TEST_ASSERT_TRUE(MqttTransportDecision(false, true, false, false, false, true, 1883) ==
                   MqttTransport::kBenchPlaintext);
  TEST_ASSERT_FALSE(MqttCommandAllowed(MqttTransport::kBenchPlaintext));
  TEST_ASSERT_FALSE(MqttCommandAllowed(MqttTransport::kRefused));
  // Bancada com credencial real, fora da LAN ou em outra porta: recusado.
  TEST_ASSERT_TRUE(MqttTransportDecision(false, true, false, true, true, true, 1883) ==
                   MqttTransport::kRefused);
  TEST_ASSERT_TRUE(MqttTransportDecision(false, true, false, false, false, false, 1883) ==
                   MqttTransport::kRefused);
  TEST_ASSERT_TRUE(MqttTransportDecision(false, true, false, false, false, true, 8883) ==
                   MqttTransport::kRefused);
  // TLS + bancada ao mesmo tempo é contradição: recusado.
  TEST_ASSERT_TRUE(MqttTransportDecision(true, true, true, true, true, true, 8883) ==
                   MqttTransport::kRefused);
}

int main() {
  UNITY_BEGIN();
  RUN_TEST(test_lan_hosts);
  RUN_TEST(test_url_host);
  RUN_TEST(test_json_escape_unit_name);
  RUN_TEST(test_mqtt_transporte_padrao_seguro);
  return UNITY_END();
}
