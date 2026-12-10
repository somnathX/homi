import sys, os
# Draws the README and design-note diagrams, light and dark: python3 docs/diagrams/make.py docs/diagrams
OUT = sys.argv[1]
PAL = {
 'light': dict(bg='#ffffff', panel='#f6f6f9', card='#ffffff', stroke='#e2e2ea', text='#111118', muted='#5b5b6e', faint='#9a9aad', accent='#6366f1', accent2='#d946ef', soft='#eef0ff', ok='#16a34a', notion='#111111'),
 'dark':  dict(bg='#0d1117', panel='#161b22', card='#1c2129', stroke='#30363d', text='#e6edf3', muted='#9da7b3', faint='#6e7681', accent='#818cf8', accent2='#e879f9', soft='#1e2240', ok='#4ade80', notion='#e6edf3'),
}
SRC = [('Slack','#E01E5A'),('Teams','#5B5FC7'),('Gmail','#EA4335'),('Calendar','#4285F4'),('Notion','NOTION'),('Drive','#0F9D58'),('Linear','#5E6AD2'),('GitLab','#FC6D26')]
FONT = 'ui-sans-serif, -apple-system, BlinkMacSystemFont, &quot;Segoe UI&quot;, Inter, Helvetica, Arial, sans-serif'

def head(w, h, p, label):
    return f'''<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}" role="img" aria-label="{label}" font-family="{FONT}">
<defs>
 <marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="{p['accent']}"/></marker>
 <linearGradient id="gr" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stop-color="{p['accent']}"/><stop offset="1" stop-color="{p['accent2']}"/></linearGradient>
</defs>
<rect width="{w}" height="{h}" rx="20" fill="{p['bg']}" stroke="{p['stroke']}"/>
'''
def box(x,y,w,h,p,fill=None,r=14,dash=False,stroke=None):
    d = ' stroke-dasharray="5 5"' if dash else ''
    return f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="{fill or p["card"]}" stroke="{stroke or p["stroke"]}"{d}/>\n'
def t(x,y,s,p,size=15,weight=400,color=None,anchor='start'):
    return f'<text x="{x}" y="{y}" font-size="{size}" font-weight="{weight}" fill="{color or p["text"]}" text-anchor="{anchor}">{s}</text>\n'
def line(pts,p,both=False,dash=False):
    d = 'M' + ' L'.join(f'{a} {b}' for a,b in pts)
    m = ' marker-start="url(#ar)"' if both else ''
    ds = ' stroke-dasharray="6 5"' if dash else ''
    return f'<path d="{d}" fill="none" stroke="{p["accent"]}" stroke-width="2"{ds} marker-end="url(#ar)"{m}/>\n'
def chip(x,y,name,col,p,w=None):
    c = p['notion'] if col=='NOTION' else col
    w = w or (len(name)*8.4 + 40)
    return box(x,y,w,32,p,r=16) + f'<circle cx="{x+17}" cy="{y+16}" r="5" fill="{c}"/>\n' + t(x+30,y+21,name,p,14,500), w
def pill(x,y,s,p,w):
    return box(x,y,w,28,p,fill=p['soft'],r=14,stroke=p['soft']) + t(x+w/2,y+19,s,p,13,600,p['accent'],'middle')

def architecture(p):
    W,H = 1200,600
    s = head(W,H,p,'How Homi works: the new tab talks to a helper on your Mac, which runs Claude Code against your claude.ai connectors and GitLab.')
    s += t(40,52,'How Homi works',p,22,750) + t(40,78,'Everything runs on your Mac, through your own Claude Code login. There is no Homi server.',p,15,400,p['muted'])
    # browser
    s += box(40,120,300,330,p,fill=p['panel'],r=18) + t(60,150,'YOUR BROWSER',p,12,700,p['faint'])
    s += box(60,166,260,264,p)
    s += f'<rect x="80" y="186" width="34" height="34" rx="9" fill="url(#gr)"/><circle cx="97" cy="203" r="9" fill="none" stroke="#fff" stroke-width="3"/><circle cx="97" cy="203" r="3" fill="#fff"/>\n'
    s += t(126,201,'Homi new tab',p,17,700) + t(126,220,'Chrome extension',p,13,400,p['muted'])
    for i,(a,b) in enumerate([('Briefing','who waits on you, your work'),('Your day','meetings, prep, free time'),('Plan and notes','todos, priorities'),('Ask  ⌘K','chat that knows it all')]):
        y = 258 + i*42
        s += f'<circle cx="86" cy="{y-5}" r="3.5" fill="{p["accent"]}"/>' + t(98,y,a,p,15,600) + t(98,y+18,b,p,13,400,p['muted'])
    # mac
    s += box(420,120,360,330,p,fill=p['panel'],r=18) + t(440,150,'YOUR MAC',p,12,700,p['faint'])
    s += box(440,166,320,264,p)
    s += t(460,198,'Homi helper',p,17,700) + t(460,217,'Node · starts at login · 127.0.0.1 only',p,13,400,p['muted'])
    for i,(a,b) in enumerate([('Scheduler','hourly at work, a briefing each morning'),('Background jobs','prep, drafts, Ask; run with the tab closed'),('~/.homi','memory, settings, logs; readable only by you')]):
        y = 250 + i*58
        s += box(456,y,288,48,p,fill=p['panel'],r=10) + t(470,y+20,a,p,14,650) + t(470,y+38,b,p,12.5,400,p['muted'])
    # arrow browser<->helper
    s += line([(340,290),(420,290)],p,both=True)
    s += pill(330,250,'token',p,100)
    # claude code
    s += box(860,120,300,104,p,fill=p['panel'],r=18)
    s += t(880,152,'Claude Code',p,17,700) + t(880,174,'claude -p, on your claude.ai plan',p,13,400,p['muted']) + t(880,194,'read-only tools · structured answers',p,13,400,p['muted'])
    s += line([(760,200),(810,200),(810,172),(860,172)],p)
    # connectors
    s += box(860,252,300,198,p,fill=p['panel'],r=18) + t(880,280,'claude.ai connectors',p,12,700,p['faint'])
    xs=[880,1018]; 
    for i,(n,c) in enumerate(SRC[:7]):
        cs,_ = chip(xs[i%2],296+(i//2)*38,n,c,p,w=126); s += cs
    s += line([(1010,224),(1010,252)],p)
    # gitlab
    # place GitLab under connectors? use separate row below
    s += box(860,470,300,60,p,fill=p['panel'],r=18)
    gl,_ = chip(880,484,'GitLab',SRC[7][1],p,w=110); s += gl + t(1004,505,'via glab, your To-Do list',p,13,400,p['muted'])
    s += line([(760,400),(810,400),(810,500),(860,500)],p)
    # footer
    s += box(40,470,740,60,p,fill=p['soft'],r=16,stroke=p['soft'])
    for i,(a) in enumerate(['Reads with read-only tools','Writes only when you click','Replies saved as drafts, never sent']):
        x = 60 + i*236
        s += f'<path d="M{x} {500} l5 5 l10 -11" fill="none" stroke="{p["ok"]}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>' + t(x+22,505,a,p,14,600)
    s += t(40,570,'Each new tab asks the helper for the latest memory; the helper does all the reading, on a schedule, with or without a tab open.',p,13,400,p['faint'])
    return s + '</svg>\n'

def flow(p):
    W,H = 1200,700
    s = head(W,H,p,'What Homi does every hour and every morning.')
    s += t(40,52,'A day with Homi',p,22,750) + t(40,78,'Small, cheap readers every hour; one careful run each morning that sees everything at once.',p,15,400,p['muted'])
    # lane 1
    s += box(40,104,1120,260,p,fill=p['panel'],r=18) + t(64,136,'EVERY HOUR, IN YOUR WORK HOURS',p,12,700,p['faint'])
    for i,(n,c) in enumerate(SRC):
        cs,_ = chip(64+(i%2)*122,156+(i//2)*44,n,c,p,w=112); s += cs
    s += t(64,350,'8 readers in parallel, each reads only what is new',p,13,400,p['muted'])
    stages = [('Merge in code','drop duplicates','keep your edits'),('Memory','~/.homi/memory.json','the single source of truth'),('Headline','short brief, top 3','evening wrap-up'),('New tab','updates live','even mid-refresh')]
    x0=350
    for i,(a,b,c) in enumerate(stages):
        x = x0 + i*200
        s += box(x,196,172,96,p) + t(x+16,226,a,p,16,700) + t(x+16,250,b,p,13,400,p['muted']) + t(x+16,270,c,p,13,400,p['muted'])
        if i: s += line([(x-28,244),(x,244)],p)
    s += line([(300,244),(350,244)],p)
    # lane 2
    s += box(40,390,1120,270,p,fill=p['panel'],r=18) + t(64,422,'EACH MORNING, AND WHEN YOU PRESS REBUILD BRIEFING',p,12,700,p['faint'])
    ins = ['All your sources','The previous briefing','What you closed, and why','Your instructions and prompt','Meeting notes you pasted']
    for i,a in enumerate(ins):
        y = 440 + i*42
        s += box(64,y,250,34,p,r=10) + t(80,y+22,a,p,14,500)
        s += line([(314,y+17),(380,y+17),(380,548),(420,548)],p) if i==2 else f'<path d="M314 {y+17} L380 {y+17} L380 548" fill="none" stroke="{p["accent"]}" stroke-width="2"/>\n'
    s += f'<rect x="420" y="476" width="300" height="144" rx="16" fill="url(#gr)"/>\n'
    s += t(444,512,'Briefing run',p,19,750,'#ffffff') + t(444,538,'one Claude run (Opus by default)',p,14,400,'#f1f0ff') + t(444,560,'reads every source at once,',p,14,400,'#f1f0ff') + t(444,582,'carries yesterday forward,',p,14,400,'#f1f0ff') + t(444,604,'drops only what is resolved',p,14,400,'#f1f0ff')
    outs = [('Waiting on you','who needs what, ranked'),('Your work','each workstream with a status'),('Today','3–5 steps, not already planned'),('Spoken briefing','30 seconds, made on your Mac')]
    for i,(a,b) in enumerate(outs):
        y = 446 + i*50
        s += box(790,y,350,42,p,r=10) + t(806,y+26,a,p,15,650) + t(936,y+26,b,p,13,400,p['muted'])
        s += f'<path d="M760 {y+21} L790 {y+21}" fill="none" stroke="{p["accent"]}" stroke-width="2" marker-end="url(#ar)"/>\n'
    s += f'<path d="M720 548 L760 548 M760 467 L760 617" fill="none" stroke="{p["accent"]}" stroke-width="2"/>\n'
    s += t(40,688,'Clicking Reply, Explain, Prep or RSVP starts a background job in the helper; replies come back as drafts for you to send.',p,13,400,p['faint'])
    return s + '</svg>\n'

for mode,p in PAL.items():
    open(os.path.join(OUT,f'architecture-{mode}.svg'),'w').write(architecture(p))
    open(os.path.join(OUT,f'day-{mode}.svg'),'w').write(flow(p))
print('ok')
