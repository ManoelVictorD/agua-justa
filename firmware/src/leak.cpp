// agua-justa — detecção de vazamento por fluxo contínuo (implementação).
#include "leak.h"

namespace aguajusta {

bool ValidateLeakConfig(const LeakConfig& c) {
  if (!(c.min_flow_l_min >= 0.01f && c.min_flow_l_min <= 30.0f)) return false;
  if (c.continuous_minutes < 1) return false;
  if (!(c.drip_min_flow_l_min >= 0.001f && c.drip_min_flow_l_min < c.min_flow_l_min)) return false;
  if (c.drip_minutes < 1) return false;
  if (c.night_start_min >= 24 * 60) return false;
  if (c.night_end_min > 24 * 60 || c.night_end_min <= c.night_start_min) return false;
  if (!(c.night_min_flow_l_min >= 0.001f && c.night_min_flow_l_min <= 30.0f)) return false;
  if (c.night_minutes < 1) return false;
  return true;
}

LeakDetector::LeakDetector(LeakConfig config) : config_(config) {}

bool LeakDetector::Feed(float flow_l_min, uint16_t minute_of_day, uint32_t now_ms) {
  // Fail-closed: vazão inválida é zero — nunca vira vazamento nem
  // "tudo bem" forçado.
  const float flow = (flow_l_min > 0.0f && flow_l_min < 1e6f) ? flow_l_min : 0.0f;
  const uint16_t minute = minute_of_day > 1439 ? 1439 : minute_of_day;
  uint32_t dt_min = 0;
  if (has_last_feed_) {
    dt_min = now_ms >= last_feed_ms_ ? (now_ms - last_feed_ms_) / 60000 : 0;
  }
  last_feed_ms_ = now_ms;
  has_last_feed_ = true;

  // --- fluxo contínuo (vazamento / gotejamento) ---
  if (flow >= config_.drip_min_flow_l_min) {
    if (!has_continuous_) {
      has_continuous_ = true;
      continuous_min_ = 0;
    } else {
      // Teto de 10 000 min: uma pausa longa de feed (ex.: reinício) não
      // pode estourar o contador de 16 bits.
      const uint32_t next = static_cast<uint32_t>(continuous_min_) + dt_min;
      continuous_min_ = static_cast<uint16_t>(next > 10000 ? 10000 : next);
    }
  } else {
    has_continuous_ = false;
    continuous_min_ = 0;
  }

  // --- janela da madrugada ---
  const bool in_night = minute >= config_.night_start_min && minute < config_.night_end_min;
  if (in_night && flow >= config_.night_min_flow_l_min) {
    if (!has_night_) {
      has_night_ = true;
      night_min_ = 0;
    } else {
      const uint32_t next = static_cast<uint32_t>(night_min_) + dt_min;
      night_min_ = static_cast<uint16_t>(next > 10000 ? 10000 : next);
    }
  } else {
    has_night_ = false;
    night_min_ = 0;
  }

  // --- transições ---
  LeakState next = LeakState::kOk;
  if (continuous_min_ >= config_.continuous_minutes && flow >= config_.min_flow_l_min) {
    next = LeakState::kLeak;
  } else if (has_night_ && night_min_ >= config_.night_minutes &&
             flow >= config_.night_min_flow_l_min) {
    next = LeakState::kNightLeak;
  } else if (continuous_min_ >= config_.drip_minutes &&
             flow >= config_.drip_min_flow_l_min) {
    next = LeakState::kDrip;
  }

  if (next != state_) {
    state_ = next;
    return true;
  }
  return false;
}

}  // namespace aguajusta
