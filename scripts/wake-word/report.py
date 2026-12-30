import json,glob,sys,collections
R=[json.load(open(f)) for f in glob.glob(f'm_{sys.argv[1]}_*.json')]; C=[c for r in R for c in r['clips']]; pos=[c for c in C if c['category']=='positive']; adv=[c for c in C if c['category']=='adversarial']; oth=[c for c in C if c['category'] in('noise','real_speech')]
def alarms(t):
    n=collections.Counter()
    for r in R:
        for k,v in r['long'].items():
            last=-99
            for i,s in v['over']:
                if s>=t and i-last>25: n[k]+=1; last=i
    return n
H={k:sum(r['long'][k]['sec'] for r in R)/3600 for k in R[0]['long']}; print('hours',{k:round(v,2) for k,v in H.items()},'positives',len(pos),'close-sounding',len(adv),'other clips',len(oth),round(sum(c['sec'] for c in oth)/3600,2),'h')
for t in (.3,.4,.5,.6,.7,.8,.9):
    a=alarms(t); hit=lambda l:sum(c['max']>=t for c in l)
    print(f"{t}: heard {hit(pos)}/{len(pos)} ({hit(pos)/len(pos):.0%})  close-sounding {hit(adv)}/{len(adv)}  clips {hit(oth)}  long {dict(a)} = {sum(a.values())/sum(H.values()):.2f} per hour")
t=.5
for key in ('provider','noise_bucket','party'):
    g=collections.defaultdict(list); [g[str(c[key])].append(c['max']>=t) for c in pos]; print(key,{k:f"{sum(v)}/{len(v)}" for k,v in g.items()})
print('close-sounding that wake it:',collections.Counter(c['text'].strip('.,!?').lower() for c in adv if c['max']>=t).most_common(14))
