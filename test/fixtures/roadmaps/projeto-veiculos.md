# ROADMAP.md

Ordered work plan. The ordering is deliberate: each phase is validated against
ground truth before the next source of error is introduced, so no two bugs are
ever being chased at once.

**Phases 0–4 already constitute a presentable project. Phases 5–8 are what make
it a project for this course. If the schedule slips, cut from the end, never
from the middle.**

Commit at every checkpoint. Conventional commits, `prefix: description`.

---

## Phase 0 — Scaffolding
- [x] Repository layout: `+env`, `+sensors`, `+filter`, `+planner`, `+control`,
      `+metrics`, `+viz`, `config`, `scripts`, `tests`, `paper`, `results`
- [x] Central config struct (single file, all parameters, no magic numbers
      scattered in functions)
- [x] RNG seed handling: seed set in one place, logged with every run
- [x] Logging struct: per-timestep truth, estimate, covariance, measurements
- [x] Plot helpers: maze + path + tree + covariance ellipse
- [x] Empty `paper/` with IEEEtran skeleton and `refs.bib`
- **Checkpoint:** `scripts/run_smoke.m` executes end to end on stubs

## Phase 1 — Maze and ground truth
- [x] Perfect-maze generator (DFS backtracker or randomized Prim)
- [x] Braid step: remove fraction `p_braid` of interior walls
- [x] Wall segment export; free-cell list; goal placement
- [x] Segment-based collision checking (point and swept-circle)
- [x] A* on a fine grid over the true map, to produce `L*` for the metrics
- [x] Landmark placement
- **Checkpoint:** visual validation of 10 random mazes; A* paths look sane;
      corridor width >= 3x robot radius verified programmatically

## Phase 2 — Planner with perfect information
- [x] Goal-rooted RRT* on the fully known true map, true pose
- [x] Rewiring, cost propagation, path extraction
- [x] Goal bias; bridge sampling if narrow corridors hurt
- [x] Sanity check: cost converges toward the A* optimum as samples grow
- **Checkpoint:** planner validated in isolation, before any sensing or
      estimation error exists

## Phase 3 — Mapping, still with true pose
- [x] Ultrasonic ring simulation: cone beam, max range, noise
- [x] Hand-written inverse sensor model for a cone; occupancy-grid update
- [x] Optional: specular-reflection failure at grazing incidence
- [x] Free-space assumption for unknown cells
- [x] Edge invalidation: tree edges crossing newly occupied cells
- **Checkpoint:** occupancy map converges to the true map along the traversed
      corridors; invalidation fires correctly on a scripted wall discovery

## Phase 4 — Cross-episode tree reuse, still with true pose
- [x] **Read first:** Otte & Frazzoli (RRT^X) — see REFERENCES.md
- [x] Episode loop: random start, drive to goal, teleport, repeat
- [x] Connect current position to the existing goal-rooted tree
- [x] Expand where coverage is missing; prune invalidated branches
- [x] Persist tree + occupancy map across episodes
- [x] Baseline: RRT* from scratch each episode on the same accumulated map
- [x] First metric curves: `L_k/L*_k`, planning time, nodes added
- **Checkpoint:** reuse beats the baseline on planning time and path cost, with
      ground-truth pose. **This is the first defensible result.**

  **Outcome (seed 1, 12 episodes, `scripts.validate_reuse`).** Planning time:
  reuse 5.72 s against the baseline's 11.35 s, a factor of 2.0, and per episode
  the two separate from episode 3 onwards. Path cost: reuse 0.963 against the
  baseline's 0.963 — *tied, not beaten*. Against the equal-effort control, which
  plans from scratch with the same sample budget reuse spends, reuse is clearly
  better: 0.963 against 1.141.

  The tie on cost is not a shortfall but a saturation: on the accumulated map
  both planners already reach within a few percent of the optimum, so extra
  effort buys time, not length. The honest statement of the result is therefore
  *at equal quality reuse is twice as fast, and at equal effort it is better* —
  and the second half is what attributes the gain to reuse rather than to the
  map, which is what DECISIONS D-14 asks for.

  Not shown here: convergence of the executed length. On a single seed it is
  dominated by which corner the robot happens to be teleported into, and the
  criterion of SPECS 8 is not met. That is precisely why Monte Carlo is
  mandatory, and it is evaluated in Phase 8.

## Phase 5 — EKF GNSS/INS, open loop
- [x] True trajectory first, then derive true `f_b` (with centripetal term) and
      `omega`; only then add bias and noise
- [x] IMU propagation with the Jacobians from SPECS 5.2
- [x] GNSS update; two-state Markov availability chain
- [x] NHC pseudo-measurement
- [x] Post-teleport alignment phase (straight run, course-over-ground heading)
- [x] RMSE and **NEES** computed from the start — not added later
- [x] `sigma_theta` plot over time
- **Checkpoint:** filter consistent (NEES within its chi-square bounds) on a
      scripted trajectory; drift during outages behaves as expected

  **Outcome (8 seeds, `scripts.validate_filter`).** Consistent on 7 of 8: mean
  position NEES 1.72 against a dimension of 2, and a median position RMSE of
  0.18 m. Drift across a GNSS outage is under 0.6 m once aligned, even for
  outages of 20 to 26 s, which is the non-holonomic constraint doing its job.

  The one seed that fails does so mildly — NEES 3.06 with 87 % of samples inside
  the interval, at an RMSE of 0.23 m — so it is a covariance slightly too tight,
  not an estimate going wrong. An earlier revision scored 8 of 8, using the
  *true* speed and yaw rate to decide when the robot was driving straight enough
  to align. That is a ground-truth leak of exactly the kind Phase 6 forbids, so
  the alignment now runs on the commanded speed and the bias-corrected gyro, and
  the slightly worse number is the honest one.

  **How consistency is tested, and why not the obvious way.** The time average of
  NEES over one run is *not* compared against chi-square bounds computed from the
  number of samples. Consecutive NEES values along a single filtered trajectory
  are strongly correlated, so treating thousands of them as independent shrinks
  the acceptance region to a few percent around the dimension and rejects every
  filter, consistent or not. The textbook average test needs independent runs,
  which is what Phase 8 has; for a single run the question asked here is whether
  the values are distributed like the chi-square they should be, so the test is
  the fraction falling inside the per-sample interval.

  **The one case that still degrades** is a GNSS outage that covers the start,
  before alignment has finished: seed 4 drifts 13 m across an 11 s outage. That
  is honest rather than broken — with the heading unknown over the whole circle
  and no position fix, there is nothing to hold the estimate — and the filter
  says so, which is why it stays consistent. It is the clearest illustration in
  the project of why D-07 exists.

## Phase 6 — Close the loop
- [x] Path-following controller driven by the **estimated** state
- [x] Ground truth demoted to evaluation only
- [x] Collision counting attributable to localization error
- **Checkpoint:** degrading GNSS visibly degrades navigation; the causal chain
      estimator → controller → outcome is demonstrable

  **Outcome (`scripts.validate_closedloop`, 5 outage settings x 3 seeds x 6
  episodes).** Nothing in the robot changes between settings — same planner,
  same map, same controller — only how often the receiver reports a fix, so any
  difference has to travel through the estimator.

  | GNSS available | position RMSE | contacts / episode | reached goal |
  |---|---|---|---|
  | 99 % | 0.26 m | 7.4 | 65 % |
  | 92 % | 0.34 m | 10.5 | 67 % |
  | 84 % | 0.65 m | 11.3 | 67 % |
  | 83 % | 0.45 m | 12.3 | 61 % |
  | 71 % | 0.55 m | 12.9 | 56 % |

  Contacts per episode rise monotonically, by three quarters across the range,
  and the arrival rate falls. That is the chain: worse fixes, worse estimate,
  a controller steering a body that is not where it thinks it is, and more of
  it scraping walls in a corridor only a metre wide. Position RMSE roughly
  doubles but not monotonically; with 18 episodes per setting the noise is
  visible, and tightening it is exactly what the Monte Carlo of Phase 8 is for.

  **The flat column is worth as much as the rising ones.** The distance from the
  goal at which the robot actually stops sits at 0.36-0.39 m at every setting.
  It does not degrade because it is not set by outages along the way: the robot
  stops when its estimate is within cfg.control.goalTol of the goal, and by then
  a fix has almost always arrived to pull the estimate back. Outages en route
  cost collisions and detours, not final accuracy. Reporting this as though it
  degraded would be the easiest kind of overclaiming to get away with.

  **Re-measured in Phase 8, and the chain is weaker than this table says.** The
  code changed materially after this phase was ticked — the robot now clears its
  own footprint from the map, physics and the IMU share one motion, and the
  planner can escape a mis-mapped cell — so the study was run again, at eight
  seeds instead of three. Position RMSE still degrades with outage length, from
  0.43 m to about 1.5 m across the range, but every confidence interval overlaps
  its neighbours and the two severest settings have intervals wider than their
  means. Worse for the original claim, the downstream links no longer follow:
  contacts per episode are flat at 8-13 within noise, and arrival is flat at
  0.54-0.73 with no trend. The monotone columns in the table above do not
  reproduce.

  The phase stays ticked because its checkpoint was met by the evidence
  available when it was assessed, and rewriting history would be worse than
  recording the change. But the honest current position is that only the first
  link of the chain — GNSS quality to localization error — is supported, and even
  that is directional rather than resolved. The paper reports it that way.

  Part of the cause is a protocol artefact found in Phase 8 and worth knowing
  here: the robot cannot start an episode without a fix, so every episode begins
  in the good state by construction and the long outages are spent waiting
  outside the measured window. At a 48 s mean outage the availability experienced
  during episodes is 0.80 against a chain steady state of 0.56, with 102 s spent
  waiting across six episodes. The sweep's nominal axis is not the axis the robot
  experiences, which flattens exactly the comparison this phase depends on.

## Phase 7 — Landmarks and EKF-SLAM
- [x] **Read first:** Bailey et al., IROS 2006 — see REFERENCES.md
      **Out of order, and that is a defect, not a footnote.** The paper was not
      in `papers/` when this phase was implemented, and the phase went ahead on
      Huang, Mourikis and Roumeliotis (2010) instead. It was afterwards found on
      the authors' page at ACFR Sydney and read in full. `paper/references.md`
      records what it changed; the short version is that it predicted a defect
      in `cfg.filter.landmarkInitMaxSigmaTheta` that measurement had not caught.
- [x] Landmark detector: relative body-frame position within `R_DETECT`
- [x] State augmentation on first sighting, **with cross-covariance**
- [x] Landmark refinement on revisit (loop closure)
- [x] Teleport reset policy per SPECS 5.5
- [x] NEES tracked throughout
- **Risk:** this is the phase most likely to diverge silently (Bailey et al.).
  Budget more time than the estimate suggests. Do not defer NEES.
- **Checkpoint:** revisiting a mapped landmark measurably corrects accumulated
  drift; filter stays consistent or its inconsistency is characterized

  **Outcome (`scripts.validate_slam`, 3 seeds x 6 episodes, each seed run twice
  on identical noise with landmarks on and off).**

  | seed | RMSE with | RMSE without | landmarks mapped | map error | NEES inside, with | without |
  |---|---|---|---|---|---|---|
  | 1 | 0.234 m | 0.760 m | 19 | 0.025 m | 70 % | 86 % |
  | 2 | 0.221 m | 0.253 m | 19 | 0.021 m | 89 % | 89 % |
  | 3 | 0.500 m | 0.416 m | 9 | 0.330 m | 9 % | 95 % |
  | mean | **0.318 m** | **0.476 m** | | | 56 % | 90 % |

  **Drift correction: real in aggregate, invisible per sighting.** Over 17 735
  accepted updates, 2 502 of them during GNSS outages, the mean error removed by
  one sighting is 0.4 mm, and a sighting helps 52 % of the time. That is close
  enough to a coin flip that it should not be dressed up as a result. What is a
  result is the aggregate: position RMSE falls by a third, from 0.476 m to
  0.318 m, on identical noise. The two are consistent — a single relative-position
  measurement barely moves a position that GNSS is already holding, but it does
  move heading and the gyro bias, and that is what pays off over the following
  seconds. The checkpoint's "measurably corrects" is therefore met at the level
  of a run, not at the level of an update, and with three seeds the direction is
  clear but the interval is not. Phase 8 has twenty.

  **Consistency: characterized, and the characterization is over-confidence.**
  Landmarks cost consistency exactly where the literature says they will. NEES
  falls inside the per-sample interval for 56 % of samples with landmarks against
  90 % without, and sits *above* the interval — the over-confident side — for
  23 % of samples against 8 %. The median NEES rises from 1.42 to 2.44 against a
  dimension of 2. This is the spurious information gain of Huang et al. (2010)
  and the optimism of Bailey et al. (2006): the linearized error-state model has
  an unobservable subspace one dimension smaller than the underlying non-linear
  system, so the filter earns certainty along a direction where no information
  exists. The estimate gets better and its self-assessment gets worse, which is
  the trade this phase exists to expose.

  **Seed 3 is the counterexample and is not being hidden.** It placed 9
  landmarks against 19, its landmark map is 0.33 m wrong against 0.02 m, its
  RMSE is worse with landmarks than without, and its NEES is inside the interval
  for 9 % of samples. One seed in three going the wrong way is what a three-seed
  study looks like; it is also a warning that the initialization gate is doing
  most of the work, and that where it opens on a poor pose the landmark becomes
  a permanent source of error rather than a correction.

  **Flag, from the late pre-read.** `cfg.filter.landmarkInitMaxSigmaTheta` is
  10 degrees. Bailey et al. report that EKF-SLAM symptoms appear once the true
  heading standard deviation exceeds roughly one to two degrees, and that the
  filter gives no warning when it does. The gate was set by measurement — it cut
  the landmark map error from 0.86 m to 0.03 m — but it was set without this
  number, and it is five times looser than it. Phase 8 sweeps it rather than
  quietly retuning it here.

## Phase 8 — Evaluation and paper
- [x] Monte Carlo harness: `N_SEEDS` seeds over maze and sampling
- [x] Mean plus confidence intervals for every metric
- [x] Convergence criterion evaluated
- [x] Parameter sweeps: `p_braid`, outage rate, landmark count
- [x] Final figures exported at publication quality (vector)
- [x] IEEE paper written against the figures
- **Checkpoint:** every claim in the paper traces to a figure produced by a
      seeded, reproducible script

  **Outcome.** `scripts.run_all_figures` regenerates every figure from one seed
  in one serial pass, 117 minutes. It is serial because several reported metrics
  are CPU times and two studies at once would measure the contention.

  **The reuse claim, which is the project's, holds — narrowly.** Three planning
  arms on identical maps and starts, 20 seeds x 12 episodes:

  | arm | planned L/L* | planning time |
  |---|---|---|
  | reused tree | 0.94 ± 0.03 | 0.465 ± 0.067 s |
  | scratch, full budget | 0.91 ± 0.04 | 0.842 ± 0.102 s |
  | scratch, same budget | 1.04 ± 0.07 | — |

  Reuse plans at the same quality as a full-budget rebuild in 55 % of the time,
  and better than a rebuild given the same effort. What it does *not* do is make
  the journeys shorter: distance driven is flat at 2.18 ± 0.40 across twelve
  episodes, with a first-to-last change of 0.04 ± 0.77.

  **The convergence criterion is met by none of the 20 seeds**, and the criterion
  is not being moved to fix that. `L*` is the optimum on the *true* map, so the
  ratio charges an exploring robot in full for a maze it cannot see. A criterion
  defined against the best path in the *known* map would measure something the
  robot can converge to; that is recorded as a threat to validity rather than
  applied after the fact.

  **Consistency, tested as Bailey et al. require.** Over all 184 episode traces,
  NEES averaged across runs at matched times has mean 32.8 and median 2.71
  against a 95 % interval of [1.22, 2.97]. Per episode, the time-averaged NEES
  has median 3.13, 90th percentile 28.1 and worst case 972; 52 % of episodes
  exceed the bound. The filter is not consistent, and it fails in two distinct
  ways — a typical episode is mildly over-confident, and about one in ten
  diverges and carries the mean alone. Both are reported; either alone misleads.

  **The map is the limiting component.** The no-path rate rises from zero in the
  first episode to about 0.25 by the twelfth, 15 % over the run. Map accuracy is
  flat at 0.909 ± 0.004 from about the fourth episode while coverage grows to
  0.98, so the map stops improving and only gets bigger — and the error it does
  carry is the pose error baked in by beams projected from a believed pose.

  **Sweeps.** Outage and the landmark initialisation gate were run at eight
  seeds, braid fraction and landmark count at three. Only directional evidence
  survives: position error rises about 3.5x across the outage range and the
  tightest initialisation gate gives the lowest error, both with overlapping
  intervals. Eight seeds is not enough to resolve either, and the paper says so
  rather than quoting the means alone.

  **Three defects were found by running this phase rather than by inspection.**
  Every figure before it had been exported with a near-black axes interior.
  The robot could map itself into a wall at its own goal, killing every later
  episode in three of twenty seeds. And the consistency computation discarded 162
  of 184 traces to force a common time window, selecting for episodes of
  convenient length. None of the three was visible in the code.

---

## Optional extensions, only if Phases 0–8 are complete
- Full RRT^X (SPECS 6.2 option B)
- First-Estimates Jacobian EKF, or UKF comparison framed as confirming a known
  limitation rather than as an expected improvement
- Voronoi-based maze with non-axis-aligned walls
- Belief-space planning (RRBT) — normally future work, not implementation
