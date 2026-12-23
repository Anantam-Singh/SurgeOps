# Forecast model research

The experiments behind the demand forecaster: round 1 chose the v5 model (`src/engine/ml/demandEnsemble.js`), round 2 (v6) fixed its inputs (`src/engine/ml/demandForecastModel.js`, `features.js`), round 3 (v7) its weekend factors (`computeRobustWeekendFactors`), round 4 (v8) what the boosters learn: each hour as a multiple of its normal level (`demandEnsemble.js`), round 5 (v9) how the calm-hour blend is set: chosen on each training run's last 48 hours (`chooseCalmBlend`), round 6 (v10) the hourly pattern all stores share (`computeHourShares`: surge hours out, with a test that measures how lumpy each category's orders are) and one more input, the hour three back vs normal (`features.js`). Every decision, rejected option and number is written up in [`docs/ML_Model_Decision_Log.pdf`](../../../docs/ML_Model_Decision_Log.pdf), which `make_decision_log.py` builds from `results/`.

The app itself needs none of this: production is plain JavaScript. The experiments use Python and scikit-learn to compare many model families quickly, on exactly the rows production builds. The JavaScript version of the winner was then checked to score the same as scikit-learn's.

## Rules the experiments followed

- **Same data as production.** `export.js` runs the production row builder (`buildTrainingRows`) and writes its rows to CSV. Nothing is re-implemented.
- **Rolling-origin backtest.** Each model is trained up to a cutoff and forecasts the next 24 hours it never saw, at 4 cutoffs per world.
- **Tune on practice worlds, report on an unseen one.** Every choice was made on synthetic seeds 1–5. Seed 42, the official `npm run eval` benchmark, was used only for the final check.
- **Real orders as a second judge (round 2).** `dbsnap.js` takes one read-only snapshot of your MongoDB orders and `dbcheck.js` scores every variant on it with the clock frozen, so variants are compared on identical data.

## Round 11 (surge model): surge alerts by a trained model, and which store sends stock

Until now a fixed rule raised the alerts: 50% above the five-day median and clearly more than chance. This round taught models to do it, and compared ways to pick the store that sends stock. Every entry is listed, not only the ones used.

**What is a surge here?** An hour in which demand is at least 1.5 times normal because of an added event. In the real sales (China, US) the surges are added by us, as nobody labels them; everything else in those sales is real. A few natural jumps in the real data count as false alarms, so precision there is a low estimate.

**Which data did what.** Teaching: generated worlds 101–150, half of the Chinese cities (first 62 days) and a US chain's spring. Choosing the model and the cut-offs: worlds 151–155, a quarter of the cities, the chain's summer. The tables below are from data used for neither.

### Every surge model

**Benchmark (generated, seeds 42, 1, 2)**: 13,824 hours, 2,322 surging

| Model | Precision | Recall | F1 | F1, lowest to highest of 5 starts | Accuracy | ROC-AUC | PR-AUC | Recall of surges with 5+ extra units | Caught | Missed | False alarms |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Boosting, 400 trees of 31 leaves | 92.4% | 88.2% | 90.2% | same each time | 96.8% | 0.9848 | 0.959 | 90.7% | 2047 | 275 | 168 |
| Boosting (scikit-learn) | 93.9% | 85.8% | 89.6% | 89.2–90.5% | 96.7% | 0.9849 | 0.9583 | 89.2% | 1992 | 330 | 130 |
| Extra trees | 91.6% | 87.7% | 89.6% | 89.0–90.0% | 96.6% | 0.9818 | 0.9482 | 88.5% | 2035 | 287 | 186 |
| Boosting, 300 trees of 8 leaves | 92.3% | 85.8% | 88.9% | same each time | 96.4% | 0.9823 | 0.9503 | 88.9% | 1992 | 330 | 167 |
| Boosting, 150 trees of 15 leaves | 88.9% | 88.2% | 88.5% | same each time | 96.2% | 0.981 | 0.9455 | 90.8% | 2049 | 273 | 257 |
| Random forest | 87.9% | 88.3% | 88.1% | 87.8–88.5% | 96.0% | 0.979 | 0.9389 | 89.9% | 2050 | 272 | 282 |
| Neural network | 94.6% | 76.4% | 84.5% | 78.4–88.4% | 95.3% | 0.9679 | 0.9235 | 80.1% | 1774 | 548 | 101 |
| Logistic regression | 77.1% | 91.2% | 83.5% | 83.1–83.9% | 94.0% | 0.9771 | 0.9379 | 93.9% | 2118 | 204 | 631 |
| **In the app: boosting, 250 trees of 15 leaves** | 83.7% | 80.4% | 82.0% | same each time | 94.1% | 0.9828 | 0.9531 | 91.4% | 1866 | 456 | 363 |
| **Old rule** | 73.5% | 55.6% | 63.3% | same each time | 89.2% | – | – | 73.6% | 1291 | 1031 | 466 |

**Varied generated stores**: 54,912 hours, 3,784 surging

| Model | Precision | Recall | F1 | F1, lowest to highest of 5 starts | Accuracy | ROC-AUC | PR-AUC | Recall of surges with 5+ extra units | Caught | Missed | False alarms |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Random forest | 78.3% | 55.9% | 65.2% | 65.0–65.5% | 95.9% | 0.9137 | 0.7049 | 72.1% | 2116 | 1668 | 587 |
| Boosting, 300 trees of 8 leaves | 80.0% | 54.9% | 65.1% | same each time | 95.9% | 0.9125 | 0.7036 | 71.5% | 2077 | 1707 | 521 |
| Boosting, 150 trees of 15 leaves | 76.0% | 56.7% | 64.9% | same each time | 95.8% | 0.9135 | 0.702 | 73.2% | 2144 | 1640 | 678 |
| Boosting, 400 trees of 31 leaves | 73.8% | 57.8% | 64.8% | same each time | 95.7% | 0.9152 | 0.7033 | 73.5% | 2186 | 1598 | 778 |
| Boosting (scikit-learn) | 80.0% | 54.2% | 64.6% | 64.1–64.9% | 95.9% | 0.9141 | 0.7027 | 70.6% | 2050 | 1734 | 514 |
| Extra trees | 77.7% | 54.2% | 63.9% | 63.6–64.1% | 95.8% | 0.9159 | 0.7 | 71.2% | 2052 | 1732 | 588 |
| Neural network | 71.6% | 53.7% | 61.4% | 60.6–62.4% | 95.3% | 0.8976 | 0.6533 | 70.3% | 2033 | 1751 | 810 |
| **In the app: boosting, 250 trees of 15 leaves** | 61.7% | 56.7% | 59.1% | same each time | 94.6% | 0.9131 | 0.7014 | 79.8% | 2146 | 1638 | 1333 |
| Logistic regression | 73.0% | 46.6% | 56.8% | 56.5–57.2% | 95.1% | 0.8965 | 0.6036 | 63.9% | 1761 | 2023 | 653 |
| **Old rule** | 36.1% | 53.1% | 43.0% | same each time | 90.3% | – | – | 81.9% | 2011 | 1773 | 3564 |

**Chinese cities, never seen**: 122,400 hours, 6,109 surging

| Model | Precision | Recall | F1 | F1, lowest to highest of 5 starts | Accuracy | ROC-AUC | PR-AUC | Recall of surges with 5+ extra units | Caught | Missed | False alarms |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Boosting, 400 trees of 31 leaves | 56.2% | 32.9% | 41.5% | same each time | 95.4% | 0.8364 | 0.4281 | 66.6% | 2008 | 4101 | 1563 |
| Boosting, 150 trees of 15 leaves | 53.7% | 32.9% | 40.8% | same each time | 95.2% | 0.8335 | 0.4122 | 67.7% | 2009 | 4100 | 1733 |
| Random forest | 55.8% | 31.9% | 40.6% | 40.3–40.8% | 95.3% | 0.8318 | 0.4074 | 66.7% | 1946 | 4163 | 1541 |
| Boosting, 300 trees of 8 leaves | 57.9% | 30.7% | 40.2% | same each time | 95.4% | 0.8325 | 0.4119 | 65.9% | 1877 | 4232 | 1365 |
| **In the app: boosting, 250 trees of 15 leaves** | 46.9% | 35.1% | 40.2% | same each time | 94.8% | 0.8365 | 0.4202 | 74.2% | 2143 | 3966 | 2424 |
| Boosting (scikit-learn) | 58.8% | 30.2% | 39.9% | 39.4–40.4% | 95.5% | 0.8347 | 0.4144 | 64.4% | 1846 | 4263 | 1297 |
| Extra trees | 57.5% | 29.3% | 38.9% | 38.6–39.0% | 95.4% | 0.8359 | 0.4026 | 63.9% | 1793 | 4316 | 1328 |
| Neural network | 56.9% | 29.5% | 38.8% | 38.3–39.5% | 95.3% | 0.8052 | 0.3903 | 62.4% | 1805 | 4304 | 1386 |
| Logistic regression | 49.9% | 25.0% | 33.3% | 33.0–33.6% | 95.0% | 0.8107 | 0.3293 | 55.3% | 1528 | 4581 | 1537 |
| **Old rule** | 29.2% | 34.0% | 31.4% | same each time | 92.6% | – | – | 77.4% | 2077 | 4032 | 5041 |

**US supermarket chain, autumn**: 4,320 hours, 231 surging

| Model | Precision | Recall | F1 | F1, lowest to highest of 5 starts | Accuracy | ROC-AUC | PR-AUC | Recall of surges with 5+ extra units | Caught | Missed | False alarms |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Extra trees | 64.1% | 58.3% | 61.1% | 60.2–61.6% | 96.0% | 0.9005 | 0.6254 | 81.3% | 135 | 96 | 75 |
| Boosting, 150 trees of 15 leaves | 58.8% | 56.3% | 57.5% | same each time | 95.6% | 0.8975 | 0.6013 | 77.1% | 130 | 101 | 91 |
| Boosting (scikit-learn) | 62.5% | 53.3% | 57.5% | 56.4–59.2% | 95.8% | 0.8952 | 0.5957 | 74.3% | 123 | 108 | 74 |
| Boosting, 300 trees of 8 leaves | 59.9% | 53.7% | 56.6% | same each time | 95.6% | 0.8942 | 0.5889 | 75.0% | 124 | 107 | 83 |
| Random forest | 56.8% | 56.3% | 56.5% | 56.0–57.0% | 95.4% | 0.8983 | 0.6042 | 77.9% | 130 | 101 | 99 |
| Neural network | 59.3% | 52.5% | 55.7% | 53.3–58.2% | 95.5% | 0.8806 | 0.5719 | 73.0% | 121 | 110 | 84 |
| Logistic regression | 67.5% | 45.6% | 54.4% | 53.8–55.0% | 95.9% | 0.8862 | 0.5886 | 65.9% | 105 | 126 | 51 |
| Boosting, 400 trees of 31 leaves | 55.5% | 52.4% | 53.9% | same each time | 95.2% | 0.8974 | 0.5692 | 74.3% | 121 | 110 | 97 |
| **In the app: boosting, 250 trees of 15 leaves** | 43.3% | 61.9% | 51.0% | same each time | 93.6% | 0.8966 | 0.5788 | 84.3% | 143 | 88 | 187 |
| **Old rule** | 24.8% | 63.6% | 35.7% | same each time | 87.8% | – | – | 89.3% | 147 | 84 | 445 |

**US shops, Sep–Dec, never taught**: 45,000 hours, 1,909 surging

| Model | Precision | Recall | F1 | F1, lowest to highest of 5 starts | Accuracy | ROC-AUC | PR-AUC | Recall of surges with 5+ extra units | Caught | Missed | False alarms |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Extra trees | 43.9% | 29.1% | 35.0% | 34.8–35.2% | 95.4% | 0.8078 | 0.3272 | 55.1% | 556 | 1353 | 710 |
| Random forest | 40.3% | 29.2% | 33.9% | 33.7–34.1% | 95.2% | 0.7966 | 0.3134 | 55.2% | 558 | 1351 | 826 |
| Boosting, 300 trees of 8 leaves | 43.1% | 27.8% | 33.8% | same each time | 95.4% | 0.8034 | 0.3106 | 52.8% | 531 | 1378 | 701 |
| Boosting, 150 trees of 15 leaves | 38.2% | 30.0% | 33.6% | same each time | 95.0% | 0.8046 | 0.3112 | 56.4% | 573 | 1336 | 928 |
| Boosting, 400 trees of 31 leaves | 40.8% | 28.1% | 33.3% | same each time | 95.2% | 0.7968 | 0.3059 | 53.3% | 537 | 1372 | 780 |
| Boosting (scikit-learn) | 43.4% | 27.0% | 33.2% | 33.1–33.6% | 95.4% | 0.8017 | 0.3103 | 51.6% | 515 | 1394 | 674 |
| **In the app: boosting, 250 trees of 15 leaves** | 30.0% | 37.0% | 33.1% | same each time | 93.7% | 0.8027 | 0.3104 | 65.9% | 706 | 1203 | 1650 |
| Neural network | 41.0% | 25.0% | 31.0% | 29.4–32.1% | 95.3% | 0.7781 | 0.2866 | 46.6% | 478 | 1431 | 695 |
| Logistic regression | 48.1% | 18.6% | 26.8% | 26.0–27.5% | 95.7% | 0.7841 | 0.2756 | 36.8% | 355 | 1554 | 383 |
| **Old rule** | 16.6% | 44.0% | 24.1% | same each time | 88.2% | – | – | 76.5% | 840 | 1069 | 4230 |

All columns, also recall by size of surge and false alarms per store and day: [`surge-models.csv`](results/v14/surge-models.csv). The same models on the choosing set: [`surge-now-models-choosing-set.txt`](results/v14/surge-now-models-choosing-set.txt).

- Models that start from random numbers were taught five times; the table has their average. Only the neural network depends much on its start. The others give the same result every time.
- The boosted trees and forests are within a few points of each other; the neural network and logistic regression are behind on most sets. By PR-AUC, which ignores the cut-off, the app's model is close behind the best (by 0.01 or less on three sets, 0.02 on the US shops, 0.05 on the US chain). It was taught on more rows than the others (200,000 a source, not 60,000).
- The app's model does not have the best F1 here. Its cut-off is lower on purpose (25%, or 10% when 4 or more extra units are going), so it catches more of the big surges, the ones that empty a shelf, and accepts more false alarms. An unsure alert never changes a price. It can also only go up when sales go up, so it can't say something odd.
- Against the old rule, precision is better everywhere, by 10 to 26 points. Recall is better on the benchmark and generated stores, level in China, and **lower on US sales** (1.7 points on the chain, 7 on the shops).
- The chances can be taken at their word: "10–25%" came true 14–26% of the time in every data set ([by dataset, unevenness and size of the jump](results/v14/calibration.txt)). Higher ones are too sure on the US data: on the US shops "25–50%" came true 22% of the time and "75% or more" 73%. In stores as uneven as the demo's, a first hour at three times normal was a surge about one time in nine, so the alert waits for a bigger jump or a second busy hour.
- On the official benchmark, through the app's own code, six worlds together: precision 73.5% → 81.5%, recall 60.7% → 81.3%, accuracy 90.7% → 94.4% ([all worlds](results/v14/official-benchmark.txt)). One setting was checked on these worlds as well as on others: the model takes over from the rule after five days of sales instead of seven.

### Can a surge be foreseen?

Not well, three hours ahead. On the choosing set every model stays between 27% and 29% F1 in the Chinese cities and between 22% and 25% on the US chain; generated stores give 37–42%, the simple benchmark 51–58% ([all of them](results/v14/surge-soon-models-choosing-set.txt)). That counts surges already under way as well. One that comes out of nowhere leaves no sign in earlier sales. What can be foreseen is that **a shelf will run empty before its next delivery**:

```
Chinese cities, unseen
                         precision  recall    F1   | days a shelf ran empty: warned  3+ hours ahead  average hours ahead
today's rule               43.3%    9.8%   16.0%   |     2707             73.7%        66.5%           16.4
trained surge alert        48.3%    7.5%   12.9%   |     2707             66.8%        58.0%           14.9
usual sales only           90.0%   53.0%   66.7%   |     2707             94.7%        84.8%           14.0
forecast, chance 30%       65.8%   90.2%   76.1%   |     2707             99.7%        98.0%           22.5
forecast, chance 40%       72.1%   85.3%   78.2%   |     2707             99.1%        96.7%           21.8
forecast, chance 50%       77.8%   79.6%   78.7%   |     2707             98.2%        94.7%           21.0
forecast, chance 60%       83.1%   72.6%   77.5%   |     2707             97.0%        91.2%           19.9

Generated stores, unseen
                         precision  recall    F1   | days a shelf ran empty: warned  3+ hours ahead  average hours ahead
today's rule               43.8%   13.1%   20.2%   |      636             78.1%        73.7%           17.5
trained surge alert        50.9%    9.5%   16.1%   |      636             66.7%        59.4%           14.9
usual sales only           94.8%   51.8%   67.0%   |      636             91.7%        85.1%           14.2
forecast, chance 30%       72.9%   87.1%   79.4%   |      636             99.2%        97.0%           22.0
forecast, chance 40%       79.4%   81.6%   80.5%   |      636             98.3%        95.1%           21.2
forecast, chance 50%       85.5%   76.1%   80.5%   |      636             96.5%        92.9%           20.3
forecast, chance 60%       91.5%   69.1%   78.8%   |      636             94.8%        89.3%           18.9
```

The app uses the forecast. It plans 24 hours ahead, as it doesn't know delivery times.

### Every way to move stock

Simulated deliveries, expiry dates and trips on real and generated sales; every method meets the same sales and the same mistakes in ordering. "Fewer" is against no transfers, with the worst and best network in brackets.

```

Chinese cities, unseen: 5 networks, 883,319 units wanted
                                                          short  short%   fewer (range)     wasted  fewer    trips  km/trip  units/trip  sales saved/trip
No transfers                                              108927  12.33%     0%    (0-0%)     22845     0%        0        -          -            -
Old rule and old choice of store                           93472  10.58%    14%   (9-18%)     20811     9%     8876      5.2        9.9          1.7
Trained alert, old choice of store                         96710  10.95%    11%   (8-14%)     21314     7%     6521      5.2        9.0          1.9
Forecast, any store that can spare it                      68067   7.71%    38%  (27-47%)     15563    32%     4630      7.6       31.2          8.8
Forecast, nearest store                                    68262   7.73%    37%  (27-47%)     15746    31%     4755      7.0       31.0          8.6
Forecast, fullest store                                    68039   7.70%    38%  (27-47%)     15728    31%     4386      7.7       32.3          9.3
Forecast, most worth                                       68156   7.72%    37%  (27-47%)     15744    31%     4172      7.5       32.7          9.8
Forecast, most worth, delivery time known                  58434   6.62%    46%  (40-51%)     15734    31%     4832      7.4       31.9         10.4
Forecast, most worth, plus moving food that would spoil    68143   7.71%    37%  (27-47%)     15842    31%     4214      7.4       32.6          9.7
In the app (most worth, keeps 15% reserve)                 68223   7.72%    37%  (27-47%)     15810    31%     3882      7.7       33.7         10.5
In the app, approved 1 h later                             69392   7.86%    36%  (25-47%)     15721    31%     3360      7.8       36.8         11.8
In the app, approved 3 h later                             73076   8.27%    33%  (20-45%)     15748    31%     2706      8.1       41.9         13.2
In the app, approved 6 h later                             79026   8.95%    27%  (13-44%)     15666    31%     2116      8.3       46.3         14.1
Knowing the future (can't be beaten)                       51740   5.86%    53%  (48-56%)     15131    34%     3141      7.8       40.6         18.2

Generated stores, unseen: 6 networks, 653,058 units wanted
                                                          short  short%   fewer (range)     wasted  fewer    trips  km/trip  units/trip  sales saved/trip
No transfers                                               79735  12.21%     0%    (0-0%)     16908     0%        0        -          -            -
Old rule and old choice of store                           64222   9.83%    19%   (8-34%)     13935    18%     3311      6.8       24.7          4.7
Trained alert, old choice of store                         69406  10.63%    13%   (3-18%)     15228    10%     1712      6.5       24.4          6.0
Forecast, any store that can spare it                      43415   6.65%    46%  (22-69%)     11627    31%     1703      8.8       69.6         21.3
Forecast, nearest store                                    43591   6.67%    45%  (22-68%)     11753    30%     1733      7.9       69.5         20.9
Forecast, fullest store                                    43279   6.63%    46%  (22-70%)     11733    31%     1619      8.8       71.8         22.5
Forecast, most worth                                       43495   6.66%    45%  (22-69%)     11742    31%     1444      8.7       75.4         25.1
Forecast, most worth, delivery time known                  40912   6.26%    49%  (22-70%)     11150    34%     1833      8.9       70.1         21.2
Forecast, most worth, plus moving food that would spoil    43540   6.67%    45%  (22-69%)     11864    30%     1495      8.6       73.8         24.2
In the app (most worth, keeps 15% reserve)                 44266   6.78%    44%  (22-69%)     11544    32%     1451      8.1       72.7         24.4
In the app, approved 1 h later                             44838   6.87%    44%  (22-69%)     11570    32%     1215      8.2       82.8         28.7
In the app, approved 3 h later                             45897   7.03%    42%  (21-68%)     11720    31%      996      8.3       94.8         34.0
In the app, approved 6 h later                             47604   7.29%    40%  (19-67%)     11296    33%      800      8.4      107.4         40.2
Knowing the future (can't be beaten)                       39919   6.11%    50%  (21-72%)     10700    37%     1024      9.5       93.6         38.9
```

All columns: [`transfer-methods.csv`](results/v14/transfer-methods.csv).

- Most of the gain comes from asking early and sending the right amount. Once the forecast says who can spare stock, which of those stores sends hardly changes the shortages; picking by worth needs the fewest trips.
- Swapping the rule for the trained alert alone, with the old choice of store, saves less than before, because it raises fewer alerts. It is the forecast that does the work.
- Knowing delivery times would cut shortages by another 9 points in the Chinese cities. The app has no such field yet.
- Sending fresh food away before anybody is short, to save it, added nothing.

### Choosing the sender with a trained model

Average units gained per decision, trip taken off:

```
taught on 10,620 decisions, 30,303 options
average worth of the store picked      China, choosing       China, unseen   generated, unseen
nearest                                          17.57               11.47               33.38
fullest                                          25.40               15.67               41.89
most days of stock                               27.35               16.03               37.47
arithmetic (best worth)                          28.21               16.90               49.25
trained: what it's worth                         28.16               17.26               49.12
trained: corrects the arithmetic                 28.31               17.22               49.44
trained: ranks the options                       28.06               17.02               48.97
best with hindsight                              33.64               20.02               56.89
decisions                                        5,650               1,456                 667

corrected minus arithmetic, units a decision (95% range)
  China, choosing      +0.10 (-0.17 to +0.36); another store picked in 14% of decisions
  China, unseen        +0.32 (-0.01 to +0.66); another store picked in 15% of decisions
  generated, unseen    +0.19 (-0.99 to +1.48); another store picked in 21% of decisions
```

The trained choosers beat "nearest" and "fullest" by far, but not the arithmetic by more than luck could, so the app uses the arithmetic (`transferPlanner.js`), fed by the trained forecasts.

### Rebuild

The data files are the ones of rounds 7 to 9. `<d>` is a folder outside the repository, `<r9>` the one with round 9's files.

```bash
node r11/rows.js <d>/plain-42 generated 42 plain   # one file per world or network; the top of rows.js lists the kinds
PYTHONPATH=r11 python r11/scoreboard.py <d> <r9> <d>/board "Random forest"   # or any name in models.py, rule, shipped
PYTHONPATH=r11 python r11/scoreboard.py table <d>/board
PYTHONPATH=r11 python r11/final.py <d> <r9> ship    # teach the app's model and write surge-models.json
node r11/transfer.js <d>/full/c-20.json china <r9> 20; node r11/transferboard.js <d>/t.csv "China=<files>"
node r11/warnings.js <out.json> china <r9> 20; PYTHONPATH=r11 python r11/chooser.py <d> <r9>
```

## Round 10: what published work suggests, and how much is left to win

**The rule.** Settings were chosen on one half of the sales and confirmed once on the other: Chinese cities of another group in other weeks, and US sales after 27 August 2017 (`r10/common.py`). A change ships only if it also wins there.

**1. Richer inputs, bigger and mixed models** (`choose.py`, 23 variants). Ideas from the [M5 competition](https://statmodeling.stat.columbia.edu/wp-content/uploads/2021/10/M5_accuracy_competition.pdf) and a [2026 study on the same Chinese data](https://www.mdpi.com/2411-5134/11/5/89): sales with the weekday taken out, short averages, medians, each shop's own weekday habits, spread, shop size. Change in error against v12; negative is better.

| | China | US shops | US chain |
|---|---|---|---|
| Choosing: v12 averaged with a richer model (the best) | −0.56% | −2.64% | 0.00% |
| **Confirming the same** | −0.16% | −0.98% | **+0.75%** |

Not confirmed, so not built in. More trees, squared or Huber loss, bagging and extra trees were no better. Most of the gain on "US shops" came from inputs that let the model recognise shops it had already seen.

**2. Correcting recent misses** (`recenter.py`, `live.js`). The same study got its real gain from correcting the forecast by how far off it had been. Done always, that cut the error on quick-delivery stores by about 3% and raised it on US shops by 1 to 1.5%. So it is now per category, and only on while it would have cut the network's error by 4% or more over the last 14 days. In the live JavaScript, with a model that never saw these days: error −0.60% on 18 Chinese networks (12 better, 4 worse, 2 the same), and it never switched on in the US autumn. **Built in.** It needs 42 days of history to work fully.

**3. How much is left?** (`ceiling.py`) Even a perfect forecast misses, because chance decides who comes in and how much they buy. Simulated with real basket sizes:

| US chain, autumn | Now | A perfect forecast, roughly |
|---|---|---|
| Whole day | 85.3% | 88.3% |
| Next hour | 51.2% | 53.6% |

So a much better score isn't possible on this kind of sales, whatever the model.

Not tested: ready-made forecasting models such as [Chronos-2](https://arxiv.org/abs/2510.15821). They need a large download, are far too heavy for a small server, and we found no published comparison with boosted trees on shop sales.

```
export PYTHONPATH=r10
python r10/build.py <r9> <r8> <r7> <r10>; python r10/choose.py <r9> <r10>; python r10/choose.py <r9> <r10> confirm "v12 + more inputs"
python r10/recenter.py <r9> <r10> choose; python r10/recenter.py <r9> <r10> confirm category,7,7 0.04; python r10/ceiling.py <r8> <r7>
python r10/export_days.py <r9> <r8> <r10>; node r10/live.js <r10>/days.json 42
```

## Rounds 8 and 9 (v12): more data, more inputs, other shops

**The data.** [FreshRetailNet-50K](https://huggingface.co/datasets/Dingdong-Inc/FreshRetailNet-50K) (Dingdong-Inc, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), [paper](https://arxiv.org/abs/2505.16319)): hourly sales of 898 quick-delivery stores in 18 Chinese cities, March to July 2024, with discounts, campaigns, days off, weather and out-of-stock hours. It was the closest open match to a Blinkit-style shop we found; no open Indian order data turned up. 216 stores in 15 cities were grouped into 36 networks of six. The products are fresh food in unnamed categories. The second source is a whole year of the US baskets from round 7.

**1. Which inputs help the next hour?** Change in error; negative is better.

| Added input | Learned from a network's own two weeks | Learned from other cities, whole-day effect |
|---|---|---|
| Days off, holidays | +0.28% | +0.21% |
| Day of the month, payday | +0.73% | +0.13% |
| Weather | +0.65% | +0.37% |
| Discounts | +0.26% | +0.50% (with campaigns) |
| Campaigns | +0.16% | |
| Which store | +0.03% | |
| Days off, weather and prices together | not finished | −0.03% |

None earned a place. In the US year, discounts (−0.02% and −0.18% in the two halves), coupons, paydays and the days to an occasion made no reliable difference either. The hour, the weekday and recent sales already carry most of it.

**2. A model taught on other shops.** What does carry over is how shops behave in general. Forecasting whole days, trained on 36 Chinese networks and US sales up to 27 August 2017. "China" is cities *and* weeks the model never saw. Accuracy per store and category, one and two days ahead:

| Model | China | US autumn | US September to December |
|---|---|---|---|
| The app until now | 82.8% | 84.4% | 77.7% |
| **Boosting, absolute, smaller** (shipped) | 84.1% | 85.2% | 78.3% |
| Boosting + extra trees | 84.3% | 84.9% | 78.3% |
| Boosting, absolute (LightGBM) | 84.2% | 85.1% | 78.3% |
| Boosting (scikit-learn) | 84.1% | 84.9% | 78.4% |
| Boosting, absolute, larger | 84.0% | 84.8% | 78.3% |
| Boosting, squared (LightGBM) | 84.3% | 84.7% | 78.1% |
| Extra trees | 84.3% | 84.7% | 78.1% |
| Boosting + neural network | 84.3% | 85.0% | 77.8% |
| Random forest | 84.1% | 84.8% | 77.8% |
| Boosting, only China | 84.2% | 84.8% | 77.5% |
| Huber regression | 84.2% | 84.1% | 77.8% |
| Boosting, only US | 82.8% | 84.6% | 78.4% |
| Neural network | 84.0% | 84.5% | 76.6% |
| Ridge | 83.8% | 83.6% | 77.2% |

The small booster was picked because it is level with the best and simple enough to ship. The three columns were also used to choose it, so expect slightly less in use. Weather, discounts, days off and the day of the month were tried here too, without a reliable gain. Mixing it with the old formula was worse on all three (`mix.py`). It expects real, uneven sales: a shop selling exactly the same every day would be forecast up to 14% too high at weekends.

**3. The next hour** (`hourly.py`). A pair of boosters taught the same way, averaged half and half with the network's own: error −0.96% on China's unseen cities and weeks (33 of 36 networks better), −0.10%, −0.39% and −0.27% on US spring, summer and autumn. Built into the live JavaScript:

| | v11 | v12 |
|---|---|---|
| US autumn accuracy | 51.15% | 51.24% |
| US autumn error in busy hours | 11.96 | 11.81 |
| Generated benchmark, seeds 42, 1, 2: accuracy | 72.6, 73.1, 73.2% | 72.8, 73.4, 73.6% |
| R² | 0.780, 0.817, 0.741 | 0.789, 0.820, 0.773 |
| Forecasts within 20% or 2 units | 67.9, 66.8, 69.4% | 67.7, 66.7, 69.1% |
| Early surge warning (F1) | 57.3, 55.7, 57.5% | 55.1, 55.1, 56.2% |

The early warnings got worse on generated sales and slightly better on real ones, which counted for more. "Busy" here means at least 1.5 times normal and 5 units more, a different cut from round 7's.

**4. After a rush** (`jumps.py`, `floor.py`, `shoppers.py`). Trying the live app showed a gap: just after 24 shoppers bought 55 units at night, the next hour was forecast at 1. The trees learn multiples of normal, and at night normal is near zero. In the quick-delivery stores, 60% or more of a jump of 10 units or more in a quiet hour carried into the next one, about twice what was forecast. In US supermarkets only about 5 to 10% did, because there it is usually one big basket. So after an hour with 10 or more separate shoppers and at least 4 times normal sales, the forecast is now at least normal plus half the jump. That applied to 2 of 13,500 US forecasts. The Chinese data has no shopper counts, so there only a version by units could be tested: it cut the error in the hours it touched by about 20%. The table above includes it.

**5. Occasions** (`occasions.py`). Around nine US occasions in 2017, sales ran up to 59% over forecast in the three days before. Guessing each occasion's effect from the other eight raised accuracy near them from 73.0% to 74.2%, but helped on only 5 of the 9, and it was the best of eight variants. So the daily forecast uses these effects pulled strongly towards "no change", as a starting estimate (`data/occasion-effects.json`), and says so on screen. They come from US shops. How far they fit Diwali or a cricket match can only be learned from real orders on those days.

```
python r8/year.py ...; python r9/build.py ...          # see the top of each file
node r9/rows.js ...; python r9/inputs.py <r9> local    # inputs, each network on its own
python r9/stack.py <r9> local; python r9/stack.py <r9> correct
python r9/daily.py <r9>; python r9/outside.py <r9> <r8> <r7>; python r9/models.py <r9> <r8> <r7>; python r9/mix.py <r9> <r8> <r7>
python r9/jumps.py <r9> <rows.csv>; python r9/floor.py <r9> <rows.csv>; python r9/shoppers.py <r7> <rows.csv>
python r9/hourly.py <r9> <r7 rows>; python r9/occasions.py <r9> <r8>
python r9/train_shared.py <r9> <r8> <r7> <r7 rows>      # writes src/engine/ml/shared-models.json
```

## Round 7 (v11): real supermarket baskets

Rounds 1 to 6 judged models on generated sales. This round uses real ones (`server/data/grocery-history`), three weeks each from spring, summer and autumn 2017. For each of the last seven days of a season, a model trains on everything before midnight and forecasts that day hour by hour: about 58,000 training rows and 4,500 forecasts a season. Choices were made on spring and summer. Autumn only confirmed the final one.

**1. 28 models with v10's inputs** (`r7/bench.py`). Error is units per hour; busy hours are those well above normal.

| Model | Family | Accuracy | Error | Busy hours | Autumn accuracy | Autumn error | Autumn busy |
|---|---|---|---|---|---|---|---|
| Boosting, absolute loss, multiples | Boosting | 51.9% | 4.26 | 15.05 | 50.9% | 3.93 | 13.78 |
| LightGBM, absolute loss | Boosting | 51.8% | 4.27 | 15.13 | 50.8% | 3.94 | 13.98 |
| GLM + absolute boosting | Ensemble | 51.6% | 4.28 | 14.46 | 50.6% | 3.95 | 13.42 |
| Normal level | No learning | 51.6% | 4.28 | 15.23 | 50.7% | 3.95 | 13.90 |
| Boosting, absolute loss | Boosting | 51.6% | 4.28 | 15.26 | 50.8% | 3.94 | 14.14 |
| **v10, the live model then** | Ensemble | 51.6% | 4.29 | 14.40 | 50.8% | 3.94 | 13.24 |
| GLM + extra trees + absolute boosting | Ensemble | 51.5% | 4.30 | 14.17 | 50.6% | 3.95 | 13.04 |
| Extra trees, multiples | Bagging | 51.4% | 4.30 | 13.51 | 49.8% | 4.02 | 12.29 |
| GLM + normal level | Ensemble | 51.3% | 4.31 | 14.44 | 50.1% | 3.99 | 13.28 |
| Boosting, Poisson loss, multiples | Boosting | 51.1% | 4.33 | 13.64 | 50.1% | 4.00 | 12.48 |
| Support vector regression | Kernel | 51.1% | 4.33 | 15.06 | 49.6% | 4.04 | 13.71 |
| Boosting, Poisson loss | Boosting | 50.9% | 4.35 | 13.52 | 49.5% | 4.04 | 12.44 |
| Random forest, multiples | Bagging | 50.8% | 4.36 | 13.51 | 49.6% | 4.04 | 12.31 |
| GLM + extra trees | Ensemble | 50.7% | 4.36 | 13.61 | 49.5% | 4.04 | 12.54 |
| Extra trees | Bagging | 50.6% | 4.37 | 13.56 | 49.6% | 4.03 | 12.40 |
| Neural network | Neural | 50.5% | 4.39 | 13.61 | 48.5% | 4.12 | 12.44 |
| Boosting, squared loss | Boosting | 50.5% | 4.39 | 13.51 | 49.3% | 4.06 | 12.43 |
| LightGBM, Poisson loss | Boosting | 50.3% | 4.40 | 13.66 | 49.4% | 4.05 | 12.56 |
| Random forest | Bagging | 50.2% | 4.41 | 13.58 | 49.2% | 4.07 | 12.49 |
| Ridge regression | Linear | 50.1% | 4.42 | 13.76 | 48.9% | 4.09 | 12.56 |
| Classic gradient boosting | Boosting | 50.0% | 4.43 | 13.59 | 48.8% | 4.10 | 12.54 |
| Poisson GLM | Linear | 50.0% | 4.43 | 13.64 | 48.8% | 4.10 | 12.66 |
| k-nearest neighbours | Neighbours | 49.2% | 4.50 | 14.10 | 47.4% | 4.21 | 12.90 |
| Neural network, multiples | Neural | 48.7% | 4.54 | 13.81 | 47.9% | 4.17 | 12.60 |
| Decision tree | Tree | 47.3% | 4.67 | 13.70 | 46.2% | 4.31 | 12.83 |
| 5-day same-hour median | No learning | 44.7% | 4.90 | 14.79 | 43.0% | 4.56 | 13.41 |
| Same hour last week | No learning | 36.4% | 5.63 | 13.86 | 35.5% | 5.16 | 11.96 |
| Last hour | No learning | 31.7% | 6.05 | 13.81 | 30.4% | 5.57 | 12.79 |

The good models are within 2% of each other. Those that forecast the median have the lowest error but fall short in busy hours; those that forecast the mean are the other way round. None is clearly better than v10.

**2. New inputs** (`r7/inputs.py`). This weekday against other days, and the same time last week, helped every model. How the whole store or the whole chain was doing in the last hours did not. The weekday inputs work as well from one store's own history as from all stores'.

**3. Averaging the two boosters** (`r7/blend.py`), at all hours, beat v10's more complicated mix. Built into the live JavaScript and scored there:

| | Spring and summer | | | Autumn | | |
|---|---|---|---|---|---|---|
| | Accuracy | Error | Busy hours | Accuracy | Error | Busy hours |
| v10 | 51.6% | 4.286 | 14.40 | 50.8% | 3.937 | 13.24 |
| **v11** | **52.0%** | **4.248** | **14.24** | **51.2%** | **3.911** | **12.95** |

v11 had the lower error on 13 of 14 days, then on 6 of 7 in autumn. The gain is small, about 1%: an hour in one store is mostly chance. Real sales are also much harder than the generated ones, where v10 scored 73.0% and v11 scores 72.6%, so v11 gives up a little there.

Not counted in v11's favour: the share of forecasts within 20% or 2 units went from 58.3% to 57.7% in autumn, and from 55.5% to 55.9% in spring and summer.

```bash
# The dataset files: see server/data/grocery-history/README.md. <dir> is any folder outside the repository.
python ../../data/grocery-history/build_history.py products.rda transactions.rds 2017-02-27 <dir>/spring.csv.gz
python ../../data/grocery-history/build_history.py products.rda transactions.rds 2017-05-29 <dir>/summer.csv.gz
cp ../../data/grocery-history/orders.csv.gz <dir>/autumn.csv.gz
node r7/rows.js <dir>/spring.csv.gz <dir>/spring.csv     # and summer, autumn; the live model's forecasts go in with the rows
python r7/bench.py <dir>; python r7/inputs.py <dir>; python r7/blend.py <dir>; python r7/blend.py <dir> autumn
```

The tables above used v10's rows. To rebuild those, or to run the scripts of rounds 1 to 6 that need the Poisson GLM or `chooseCalmBlend`, check out commit `6ff303d`.

## Reproduce

Requirements: Node 18+, and Python 3.10+ with `numpy pandas scipy scikit-learn joblib matplotlib reportlab`.

```bash
cd server/eval/research
# 1. Export datasets (data/ is git-ignored, ~40 MB)
for s in 1 2 3 4 5 42; do node export.js ../.. data/s$s.csv synth $s 14 7,9,11,13 12; done
for s in 1 2 3; do node export.js ../.. data/big$s.csv synth $s 30 22,24,26,28 21; done
node export.js ../.. data/db.csv db          # your MongoDB orders, read-only

# 2. Experiments (each writes results/*.json)
python bench1.py     # 18 model families side by side
python bench2.py     # richer features, median forecasts, ensembles
python bench3.py     # learning curves: days of history, number of rows
python bench4.py absolute_error && python bench4.py offset_poisson   # over/under-fitting curves
python bench5.py '{"learning_rate":0.03,"max_leaf_nodes":8,"min_samples_leaf":20,"max_iter":400}'
python bench6.py     # synthetic data added to real history?
python bench7.py     # training window, confidence calibration
python bench8.py     # recency weighting
python bench9.py     # blend re-selected on surge hours
python bench10.py    # which lag features earn their keep
python bench11.py    # dispersion estimators (Python reference)
python bench12.py    # surge-aware switch

# 3. JavaScript checks
node jsbench.js ../.. '{"loss":"absolute","learningRate":0.05,"maxIter":300,"maxLeafNodes":15,"minSamplesLeaf":20,"l2":1}'
node jsbench.js ../.. '{"model":"glm"}'
node calib-js.js ../..                       # confidence calibration in the real JS pipeline
npm i --no-save ml-random-forest && node compare-db.js ../..   # v4 vs v5 on your orders (read-only)
node smoke-prod.js ../..                     # production training + a live forecast (read-only)

# 4. Round 2 (v6): where the error is, and the fixes
# bench1-12 above ran on v5's rows; export.js now writes v6's rows plus truth columns
# (true normal, event and festival per hour) and candidate inputs.
for s in 1 2 3 4 5 42; do node export.js ../.. data/s$s.csv synth $s 14 7,9,11,13 14; done
python decompose.py s1,s2,s3,s4,s5           # error vs the oracles, by kind of hour and store size
python upper.py s1,s2,s3,s4,s5 14 s14        # upper bounds (perfect normal level) and quick input tests
./variants.sh E '{}' s1 s2 s3 s4 s5 && python evalv.py E s1,s2,s3,s4,s5   # one estimator variant (see variants.sh)
python tune_e.py E s1,s2,s3,s4,s5            # surge switch and blend weights
python tune_gbm.py E s1,s2,s3,s4,s5          # boosting settings on the new inputs
node dbsnap.js ../.. && node dbcheck.js ../.. v6   # your orders: read-only snapshot, then score

# 4b. Round 3 (v7): weekend factors
node weekend_factor_error.js                 # each estimator's error vs the true lift (weekend_estimators.js)
for m in current robust robust+hier+all oracle; do ./wvariants.sh Wsame_$m $m 0 0 s1 s2 s3 s4 s5; ./wvariants.sh Wvar_$m $m 0.15 0.05 s1 s2 s3 s4 s5; done
for n in dv/W*; do python evalw.py ${n#dv/} s1,s2,s3,s4,s5; done   # forecast accuracy per estimator
(cd ../.. && npm run eval -- --weekend-spread=0.15)                  # official benchmark with stores whose weekend lifts differ
for s in 1 2 3 42; do node detector_weekend.js $s; done; for s in 1 2 3; do node detector_weekend.js $s 0.15; done   # surge detector, both factors
node detector_weekend_db.js                  # detector verdicts on your orders with both factors (needs dbsnap.json)

# 4c. Round 4 (v8): fair ceiling, other models, multiples of normal (r4/; rows from round 3's Wsame_robust / Wvar_robust exports)
node r4/dbrows.js                            # your orders' hold-out rows for the lab twin -> dv/DB/db.csv (needs dbsnap.json)
python r4/round4_summary.py                  # v7 vs v8 by kind of hour, against the fair ceiling (also r4/ceiling.py)
LAB_DATA=dv/Wsame_robust python r4/ratio.py; LAB_DATA=dv/Wvar_robust python r4/ratio.py   # which boosters learn multiples
python r4/dbsplit.py                         # the same on your orders
python r4/alt.py                             # random forest, extra trees, neural net, no-learning baselines (same rows)
python r4/surge.py                           # median / quantile / surge-rows-only surge boosters (D39)
python r4/blend.py && python r4/blend2.py    # calm hours from the plain normal level (D40)
python r4/feat.py; python r4/settings.py; python r4/tune4.py   # extra inputs, re-tuning (D42, D43)
node dbcheck.js ../.. v8_final               # live JavaScript on your orders (results/v8/db_v8_*; the blend variants used a temporary switch, since removed)
for s in 1 2 3 42; do (cd ../.. && node eval/run.js --seed=$s --out=<dir>); done   # official benchmark per world (and --weekend-spread=0.15 for seeds 1-3) -> results/v8/official_v7_vs_v8.json

# 4d. Round 5 (v9): bagging and a blend chosen on the latest hours (r5/, same lab data as round 4)
python r5/bag.py                             # average of several boosters on row subsamples (D45)
LAB_DATA=dv/Wsame_robust python r5/stack.py; LAB_DATA=dv/Wvar_robust python r5/stack.py   # calm-hour blend chosen on the last 24/48/72 h (D46-D49)
node r5/db_blend_js.js                       # the blend the live JavaScript picks on your orders
node dbcheck.js ../.. v9_final               # live JavaScript on your orders -> results/v9/db_v9_final.json; official runs as above -> results/v9/official_v8_vs_v9.json

# 4e. Round 6 (v10): where v9 loses, your orders taken apart, a cleaner hourly pattern, the hour three back (r6/)
LAB_DATA=dv/Wsame_robust python r6/cache.py Wsame_robust   # v9's parts on validation and test hours -> dv/r6/<name>.pkl (same for Wvar_robust; python r6/cache.py DB)
python r6/gap.py Wsame_robust                # gap to the fair ceiling by kind of hour -> results/v10/gap_*.json
python r6/post.py Wsame_robust Wvar_robust DB DB_aligned; python r6/surge_scale.py   # ideas applied after the models (D51-D53)
node r6/dbrows_aligned.js ../.. dv/DB_aligned/db.csv 1796852712850 && python r6/aligned_oracle.py && python r6/cache.py DB_aligned   # demo stores on the generator's own hours (D50)
python r6/demo_oracle.py; python r6/db_anatomy.py   # the generator's settings as a forecast; what the your-orders check is made of -> results/v10/db_anatomy.json
r6/variants.sh <tag> <passes> <z> <est|poisson>     # cleaned-pattern rows (D54) for all four data sets; the SURGEOPS_SHARE_* switches it set were temporary and are gone, so it now exports v10's rows
# cache each variant as above (LAB_DATA=dv/Wsame_<tag> ...; python r6/cache.py DB_<tag> / DBal_<tag>; FEATS_EXTRA=thirdHourVsProfile for the v10 rows), then:
python r6/summarize.py lab                   # -> results/v10/pattern.json, lab_v9_vs_v10.json
LAB_DATA=dv/Wsame_p2z35est DB_TAG=p2z35est python r6/runlen.py   # run length and the hour three back as booster inputs (D55, D56), same for Wvar
node r6/dbcheck2.js ../.. <label> [aligned]  # live JavaScript on your orders, as before or aligned -> results/v10/db_<label>.json
python r6/summarize.py official <v9 runs> <v10 runs> v10 official_v9_vs_v10   # official runs as above (each change alone: official_v9_vs_v10a, _v10b)

# 5. The PDF
python make_decision_log.py                  # -> docs/ML_Model_Decision_Log.pdf
```

`compare-db.js`, `dbsnap.js`, `export.js db` and `smoke-prod.js` read `MONGO_URI` from `server/.env` and only ever read. `dbsnap.json` (the snapshot) is git-ignored: keep it local.
