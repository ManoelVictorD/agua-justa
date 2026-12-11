// Testes Unity do detector de vazamento (firmware/src/leak.h/.cpp).
// Espelham simulator/src/leak.test.ts — as mesmas fronteiras.
#include <unity.h>

#include "leak.h"

using namespace aguajusta;

void setUp() {}
void tearDown() {}

static constexpr uint32_t kMinMs = 60000;

static void FeedMinutes(LeakDetector& d, float flow, uint16_t minutes, uint32_t start_ms = 0,
                        uint16_t minute_of_day = 12 * 60) {
  for (uint16_t i = 0; i < minutes; i++) {
    d.Feed(flow, minute_of_day, start_ms + i * kMinMs);
  }
}

void test_config_validation() {
  TEST_ASSERT_TRUE(ValidateLeakConfig(LeakConfig()));
  LeakConfig bad;
  bad.min_flow_l_min = 0.0f;
  TEST_ASSERT_FALSE(ValidateLeakConfig(bad));
  bad = LeakConfig();
  bad.drip_min_flow_l_min = 1.0f;
  TEST_ASSERT_FALSE(ValidateLeakConfig(bad));
  bad = LeakConfig();
  bad.night_end_min = 60;
  TEST_ASSERT_FALSE(ValidateLeakConfig(bad));
}

void test_leak_after_30_min() {
  LeakDetector d;
  FeedMinutes(d, 2.0f, 35);
  TEST_ASSERT_EQUAL(LeakState::kLeak, d.state());
}

void test_no_leak_before_30_min() {
  LeakDetector d;
  FeedMinutes(d, 2.0f, 29);
  TEST_ASSERT_EQUAL(LeakState::kOk, d.state());
}

void test_pause_resets_continuous() {
  LeakDetector d;
  FeedMinutes(d, 8.0f, 20);  // banho de 20 min
  FeedMinutes(d, 0.0f, 5, 20 * kMinMs);  // pausa
  FeedMinutes(d, 8.0f, 20, 25 * kMinMs);
  TEST_ASSERT_EQUAL(LeakState::kOk, d.state());
  TEST_ASSERT_LESS_THAN(30, d.continuous_minutes());
}

void test_cleared_when_flow_stops() {
  LeakDetector d;
  FeedMinutes(d, 2.0f, 35);
  TEST_ASSERT_EQUAL(LeakState::kLeak, d.state());
  bool changed = false;
  for (uint16_t i = 0; i < 2; i++) {
    if (d.Feed(0.0f, 12 * 60, 35 * kMinMs + i * kMinMs)) changed = true;
  }
  TEST_ASSERT_TRUE(changed);
  TEST_ASSERT_EQUAL(LeakState::kOk, d.state());
}

void test_drip_after_2h() {
  LeakDetector d;
  FeedMinutes(d, 0.2f, 125);
  TEST_ASSERT_EQUAL(LeakState::kDrip, d.state());
}

void test_drip_1h_not_enough() {
  LeakDetector d;
  FeedMinutes(d, 0.2f, 60);
  TEST_ASSERT_EQUAL(LeakState::kOk, d.state());
}

void test_night_leak() {
  LeakDetector d;
  FeedMinutes(d, 0.5f, 20, 0, 3 * 60);
  TEST_ASSERT_EQUAL(LeakState::kNightLeak, d.state());
}

void test_same_flow_at_noon_is_not_night_leak() {
  LeakDetector d;
  FeedMinutes(d, 0.5f, 20, 0, 12 * 60);
  TEST_ASSERT_EQUAL(LeakState::kOk, d.state());
}

void test_invalid_flow_is_zero() {
  LeakDetector d;
  TEST_ASSERT_FALSE(d.Feed(-3.0f, 12 * 60, 0));
  TEST_ASSERT_EQUAL(LeakState::kOk, d.state());
}

int main() {
  UNITY_BEGIN();
  RUN_TEST(test_config_validation);
  RUN_TEST(test_leak_after_30_min);
  RUN_TEST(test_no_leak_before_30_min);
  RUN_TEST(test_pause_resets_continuous);
  RUN_TEST(test_cleared_when_flow_stops);
  RUN_TEST(test_drip_after_2h);
  RUN_TEST(test_drip_1h_not_enough);
  RUN_TEST(test_night_leak);
  RUN_TEST(test_same_flow_at_noon_is_not_night_leak);
  RUN_TEST(test_invalid_flow_is_zero);
  return UNITY_END();
}
