import os, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common4 import *
seeds = "s1,s2,s3,s4,s5".split(",")
te, p = run(V7, seeds)
print(fmt(score(te, p)))
decompose(te, p, "v7")
# by store scale, normal hours
te = te.assign(m=np.abs(np.maximum(0, np.round(p)) - te.label), c=np.abs(np.round(te.causalRate) - te.label), ph=phase(te))
n = te[te.ph == "normal"]
print(n.groupby("scale").agg(n=("label", "size"), mean_y=("label", "mean"), m=("m", "mean"), c=("c", "mean")).round(3).to_string())
# profile error vs truth on normal hours
pe = np.log(n.profileDemand.clip(lower=1e-3) / n.normal.clip(lower=1e-3))
print("profile log-error: bias %.3f sd %.3f" % (pe.mean(), pe.std()))
