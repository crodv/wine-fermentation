# Confirmed CO2 instrumentation

Before discussing or editing CO2 measurement, conversion or Kalman measurement
uncertainty, read `configs/co2_instrument.json`.

The user explicitly confirmed on 2026-11-05:

- Instrument range: **0–50 SCCM**.
- Calibration gas: **air**.
- CO2 conversion factor: **0.74**, confirmed correct for this setup.

Treat these as established user-provided facts. Do not ask the user to confirm
them again, and do not mark them as pending in reports or notebooks. Revisit
them only if the user reports an instrumentation change or contradictory new
evidence requires investigation. This confirmation does not supply a standard
deviation for R or resolve the manufacturer's unspecified basis for the ±4%
gas-conversion accuracy.

# Confirmed corrected initial viable biomass

Before preparing, plotting or interpreting initial biomass, read
`configs/biomass_initial_conditions.json`. The user confirmed on 2026-11-21
that the previously labelled reference values ARE the real corrected initial
measurements, not alternative model assumptions:

- LAB019: 0.2831619028436019 g/L.
- LAB020: 0.1533416694312796 g/L.
- LAB021: 0.2700000000000000 g/L.

Always use these values both as X0 and as the initial measured biomass point.
Earlier uncorrected initial values in archival chemistry tables are superseded;
do not plot, compare, or describe them as another valid initial measurement.
Do not infer a discrepancy between measured initial biomass and model initial
biomass from those superseded entries. Apply the correction in the analysis
view without overwriting raw archives. Keep subsequent samples unchanged.
Plot the initial sample with the same marker and series legend as the other
biomass samples, with no separate initial-sample legend or marker.
Sensitivity scenarios are hypothetical changes to this confirmed measurement,
not evidence that this corrected measurement is wrong. Revisit the values only
if the user supplies a new correction.
