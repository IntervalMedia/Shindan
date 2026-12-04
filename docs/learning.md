# Guided learning procedures (stage 0 of active functions)

Approved by the owner on 2026-12-04. Since 0.16.0.

The ECM learns three things on its own when the driver follows a set sequence with the ignition
and the accelerator pedal: the released pedal position, the closed throttle position and the idle
air volume. The 2003 FX35 service manual gives each "without CONSULT-II" (section EC, EC-63…EC-64).
The program only guides: it shows the steps one by one, counts the waits, beeps when a timed step
ends, and checks conditions and the result through OBD live data the user started himself.

**Nothing new goes to the car.** No byte is added to any allow-list; during the steps with the
ignition switched off and on the program must be disconnected. The only OBD traffic is ordinary live
data before and after, started by the user.

## Procedures, as in [EC]

| Procedure | Steps | Page |
|---|---|---|
| Accelerator pedal released position | pedal released; ignition ON, ≥ 2 s; OFF, ≥ 10 s; ON, ≥ 2 s; OFF, ≥ 10 s | EC-63 |
| Throttle valve closed position | pedal released; ignition ON; OFF, ≥ 10 s, the throttle valve is heard moving | EC-63 |
| Idle air volume | the two above; engine warm; conditions; OFF, ≥ 10 s; pedal released, ON, 3 s; pedal fully down and up 5 times within 5 s; 7 s; pedal down ~20 s until the MIL stops blinking and stays on; release within 3 s; start, idle 20 s; rev 2–3 times; check idle speed and ignition timing | EC-63, EC-64 |

Conditions for the idle air volume learning (EC-63): battery over 12.9 V at idle, coolant 70–100 °C,
P or N, A/C, headlamps and rear defogger off, steering straight, car standing, transmission warm
(10 minutes of driving). The program checks coolant, speed and, if the ECU gives OBD PID `42`,
the voltage; the rest the user ticks.

Result (EC-64): idle 650 ± 50 rpm and ignition timing 15 ± 5° BTDC in P or N. The program takes the
median of OBD `0C` and `0E` over warm idle samples (speed 0, 400–1000 rpm). If either is outside:
the manual's diagnostic procedure (throttle valve fully closed, PCV valve, air leaks after the
throttle), and the learning is repeated.

## Not in stage 0

Anything that makes the ECU act on a request (CONSULT "WORK SUPPORT", "ACTIVE TEST"): each needs its
own research, specification and approval.
