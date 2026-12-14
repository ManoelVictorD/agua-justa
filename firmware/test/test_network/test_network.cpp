// Testes Unity da rede segura (firmware/src/network.h) — auditoria 13/12:
// TLS-ou-LAN, host de URL sem userinfo e escape JSON do UNIT_NAME.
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
  TEST_ASSERT_FALSE(UrlHost("https://bom.example@evil.example/hook", host, sizeof(host)));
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

void test_mqtt_credencial_fora_loopback() {
  // Anônimo só em loopback.
  TEST_ASSERT_TRUE(MqttCredentialAllowed("127.0.0.1", "", ""));
  TEST_ASSERT_TRUE(MqttCredentialAllowed("localhost", "", ""));
  // LAN/remoto sem credencial completa: recusado.
  TEST_ASSERT_FALSE(MqttCredentialAllowed("192.168.0.100", "", ""));
  TEST_ASSERT_FALSE(MqttCredentialAllowed("broker.local", "", ""));
  TEST_ASSERT_FALSE(MqttCredentialAllowed("broker.example.com", "", ""));
  TEST_ASSERT_FALSE(MqttCredentialAllowed("192.168.0.100", "dev1", ""));
  TEST_ASSERT_FALSE(MqttCredentialAllowed("192.168.0.100", "", "segredo"));
  // Com usuário e senha: aceito em qualquer broker.
  TEST_ASSERT_TRUE(MqttCredentialAllowed("192.168.0.100", "dev1", "segredo"));
  TEST_ASSERT_TRUE(MqttCredentialAllowed("broker.example.com", "dev1", "segredo"));
  TEST_ASSERT_FALSE(MqttCredentialAllowed("", "dev1", "segredo"));
}

int main() {
  UNITY_BEGIN();
  RUN_TEST(test_lan_hosts);
  RUN_TEST(test_url_host);
  RUN_TEST(test_json_escape_unit_name);
  RUN_TEST(test_mqtt_credencial_fora_loopback);
  return UNITY_END();
}
