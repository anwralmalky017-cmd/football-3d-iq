// Pitch and physics constants in metres and seconds. The pitch runs along x (goal to goal) and z (touchline to touchline).
export const HL = 52.5;            // half length (goal line at x = ±HL)
export const HW = 34;              // half width (touchline at z = ±HW)
export const GOAL_W = 7.32;        // goal mouth width
export const GOAL_H = 2.44;        // crossbar height
export const POST_Z = GOAL_W / 2;  // post position on z
export const BALL_R = 0.3;         // ball radius (slightly bigger than real so it reads on a phone)
export const CIRCLE_R = 9.15;      // centre circle and free kick wall distance
export const BOX_X = HL - 16.5;    // penalty area edge
export const BOX_Z = 20.16;        // penalty area half width
export const SIX_X = HL - 5.5;     // goal area edge
export const SIX_Z = 9.16;         // goal area half width
export const PEN_X = HL - 11;      // penalty spot
export const GRAVITY = 9.8;
export const ROLL_DECEL = 1.7;     // ground deceleration of a rolling ball (m/s²)
export const KICKOFF_CD = 0.35;    // seconds a kicker cannot pick the ball up again
export const PICKUP_R = 1.0;       // distance at which a free player takes the ball
export const CLOCK_MINUTES = 45;   // game minutes shown per half
