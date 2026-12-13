// agua-justa — rede segura do firmware (lógica pura, sem Arduino.h).
//
// Mesmo padrão do ar-puro (auditoria 13/12): TLS com CA fixada ou só LAN,
// nunca texto claro remoto. Broker MQTT fora da LAN sem TLS é recusado no
// boot e webhook https exige CA — senha MQTT e texto do alerta não
// viajam em claro na internet. O alerta local (buzzer + LED) continua
// funcionando em qualquer caso.
#pragma once

#include <cstddef>
#include <cstdio>
#include <cstring>

namespace aguajusta {

// IP privado/loopback (RFC 1918 + 127/8)? Hostname público não passa:
// sem DNS aqui, só literal privado ou *.local conta como LAN.
inline bool IsPrivateIpv4(const char* host) {
  unsigned int a = 0, b = 0, c = 0, d = 0;
  char tail = '\0';
  if (std::sscanf(host, "%u.%u.%u.%u%c", &a, &b, &c, &d, &tail) != 4) return false;
  if (a > 255 || b > 255 || c > 255 || d > 255) return false;
  return a == 10 || a == 127 || (a == 172 && b >= 16 && b <= 31) ||
         (a == 192 && b == 168);
}

inline bool IsLanHost(const char* host) {
  if (host == nullptr || host[0] == '\0') return false;
  if (IsPrivateIpv4(host)) return true;
  const std::size_t len = std::strlen(host);
  return len > 6 && std::strcmp(host + len - 6, ".local") == 0;
}

// Extrai o host de uma URL http(s)://host[:porta]/... para `out`.
// Userinfo (usuario@host) não é aceito: o "@" reprova a extração, para
// o host conferido ser sempre o host real da conexão.
inline bool UrlHost(const char* url, char* out, std::size_t out_size) {
  const char* start = std::strstr(url, "://");
  if (start == nullptr) return false;
  start += 3;
  std::size_t n = 0;
  while (start[n] != '\0' && start[n] != '/' && start[n] != ':' &&
         start[n] != '?' && start[n] != '#') {
    if (start[n] == '@') return false;
    if (n + 1 >= out_size) return false;
    out[n] = start[n];
    n += 1;
  }
  out[n] = '\0';
  return n > 0;
}

// Escape JSON de string (aspas, barra, controles) — UNIT_NAME livre não
// quebra nem injeta no payload de telemetria/alerta.
inline void JsonEscape(const char* in, char* out, std::size_t out_size) {
  std::size_t n = 0;
  for (std::size_t i = 0; in[i] != '\0' && n + 7 < out_size; i += 1) {
    const unsigned char ch = static_cast<unsigned char>(in[i]);
    if (ch == '"' || ch == '\\') {
      out[n++] = '\\';
      out[n++] = static_cast<char>(ch);
    } else if (ch < 0x20) {
      n += static_cast<std::size_t>(
          std::snprintf(out + n, out_size - n, "\\u%04x", ch));
    } else {
      out[n++] = static_cast<char>(ch);
    }
  }
  out[n] = '\0';
}

}  // namespace aguajusta
