// agua-justa — detecção de vazamento por fluxo contínuo (lógica pura).
//
// Espelha o simulador TypeScript (simulator/src/leak.ts): os mesmos
// limiares (0,5 L/min por 30 min; gotejamento 0,05 L/min por 2 h;
// madrugada 0,2 L/min entre 02:00 e 05:00 por 15 min) e as mesmas
// transições. Se um mudar, o outro tem que mudar junto.
#pragma once

#include <cstdint>

namespace aguajusta {

enum class LeakState : uint8_t { kOk = 0, kLeak = 1, kDrip = 2, kNightLeak = 3 };

struct LeakConfig {
  float min_flow_l_min = 0.5f;
  uint16_t continuous_minutes = 30;
  float drip_min_flow_l_min = 0.05f;
  uint16_t drip_minutes = 120;
  uint16_t night_start_min = 120;  // 02:00
  uint16_t night_end_min = 300;    // 05:00
  float night_min_flow_l_min = 0.2f;
  uint16_t night_minutes = 15;
};

// Valida a configuração. false = inválida (não usar).
bool ValidateLeakConfig(const LeakConfig& c);

// Detector de vazamento. `Feed` recebe a vazão instantânea (L/min), a
// hora do dia em minutos (0–1439) e o relógio em ms; devolve true quando
// o estado confirmado mudou. Sem timers internos.
class LeakDetector {
 public:
  explicit LeakDetector(LeakConfig config = LeakConfig());

  // Retorna true se o estado mudou nesta chamada.
  bool Feed(float flow_l_min, uint16_t minute_of_day, uint32_t now_ms);
  LeakState state() const { return state_; }
  uint16_t continuous_minutes() const { return continuous_min_; }

 private:
  LeakConfig config_;
  LeakState state_ = LeakState::kOk;
  bool has_continuous_ = false;
  uint16_t continuous_min_ = 0;
  uint32_t last_feed_ms_ = 0;
  bool has_last_feed_ = false;
  bool has_night_ = false;
  uint16_t night_min_ = 0;
};

}  // namespace aguajusta
