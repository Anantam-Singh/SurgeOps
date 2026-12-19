import os, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common4 import *
from ratio import mk
from scipy.stats import poisson
seeds = "s1,s2,s3,s4,s5".split(",")
te, p = run(mk(), seeds)
te = te.assign(pred=np.maximum(0, np.round(p)), ph=phase(te))
# rows where the previous hour was inside an event (evPrev>1): continuing or just ended
s = te[(te.evPrev > 1)].copy()
s["cont"] = (s.evSame == 1)
s["prevHourIdx"] = np.where(s.cont, s.evHour - 1, 0)  # unknown for ended; compute from evHour of prev
print("P(continue) overall:", s.cont.mean().round(3), " n", len(s))
s["mb"] = pd.cut(s.evPrev, [1, 1.5, 2.5, 4.1])
s["switch"] = s.recentVsProfile >= 1.5
print(s.groupby(["mb", "cont"]).agg(n=("label", "size"), y=("label", "mean"), pred=("pred", "mean"), normal=("normal", "mean"), switch=("switch", "mean"), ratioLast=("recentVsProfile", "mean")).round(2).to_string())
s["sb"] = s.scale
print(s[s.evPrev >= 1.5].groupby(["sb"]).agg(n=("label", "size"), cont=("cont", "mean"), y=("label", "mean"), pred=("pred", "mean"), normal=("normal", "mean"), m=("evPrev", "mean"), switch=("switch", "mean")).round(2).to_string())
