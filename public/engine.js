/* Sole CRM automation engine. Shared by the browser and the server so both compute the same queue. */
(function(root){
function create(getS){
const S=new Proxy({},{get:(_,k)=>getS()[k]});
const TZ='Australia/Sydney';
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:TZ,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const p2=n=>String(n).padStart(2,'0');
const ds=x=>x.getFullYear()+'-'+p2(x.getMonth()+1)+'-'+p2(x.getDate());
let T=today();
const pd=s=>{const[y,m,d]=String(s).slice(0,10).split('-').map(Number);return new Date(y,m-1,d)};
const add=(s,n)=>{const x=pd(s);x.setDate(x.getDate()+n);return ds(x)};
const diff=(a,b)=>Math.round((pd(b)-pd(a))/864e5);
const DW=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'],MO=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const fmt=s=>{if(!s)return '';const x=pd(s);return DW[x.getDay()]+' '+x.getDate()+' '+MO[x.getMonth()]};
const fmtY=s=>{if(!s)return '';const x=pd(s);return x.getDate()+' '+MO[x.getMonth()]+' '+String(x.getFullYear()).slice(2)};
const rel=s=>{const n=diff(T,s);return n===0?'Today':n===1?'Tomorrow':n===-1?'Yesterday':n<0?(-n)+' days ago':'In '+n+' days'};
const money=n=>'$'+Math.round(+n||0).toLocaleString('en-AU');
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,6);
const now=()=>{const x=new Date();return T+'T'+p2(x.getHours())+':'+p2(x.getMinutes())};
const first=n=>{const w=String(n||'').trim().split(/\s+/);return w.includes('and')?w.slice(0,-1).join(' '):w[0]||'there'};
const C=id=>S.contacts.find(c=>c.id===id);
const P=id=>S.props.find(p=>p.id===id);
const nm=id=>C(id)?.name||'';
/* ---------- automation rules ---------- */
const sig='{agent}\nSole Real Estate';
const RULES=[
{id:'arrears',grp:'Tenancies',name:'Rent arrears ladder',why:'Starts the day rent falls behind and escalates at 3, 7, 10 and 14 days. Only the latest step shows, so nobody gets a pile of reminders.',ladder:1,
 steps:[
 {at:3,ch:'SMS',to:'tenant',tpl:'Hi {first}, friendly reminder from Sole Real Estate that rent for {addr} is {days} days behind (paid to {paidto}). If you have already paid, please ignore this. Otherwise could you bring it up to date today? Thanks, {agent}'},
 {at:7,ch:'Email',to:'tenant',sub:'Rent arrears: {addr}',tpl:'Hi {first},\n\nOur records show rent for {addr} is paid to {paidto}, which is {days} days in arrears (about {owed}).\n\nPlease pay the outstanding amount within 3 days, or call us today to arrange a payment plan. If rent stays unpaid for 14 days we may need to issue a termination notice under the Residential Tenancies Act 2010 (NSW).\n\nKind regards,\n'+sig},
 {at:10,ch:'Email',to:'owner',sub:'Arrears update: {addr}',tpl:'Hi {first},\n\nA quick heads up that your tenant at {addr} is {days} days behind on rent (about {owed}). We have sent a reminder and a formal arrears letter and are following up by phone.\n\nIf it reaches 14 days we will recommend a termination notice for non-payment and keep you updated every step.\n\nKind regards,\n'+sig},
 {at:14,ch:'Task',to:'me',tpl:'Prepare 14 day termination notice for non-payment: {addr} ({days} days, {owed})'}],
 scan:()=>S.props.filter(p=>p.status==='Leased'&&p.paidTo&&p.paidTo<T).map(p=>({eid:p.id,anchor:p.paidTo,p}))},
{id:'lease',grp:'Tenancies',name:'Lease renewal run',why:'90 days out, ask the owner about renewal and rent. 75 days out, offer the tenant a renewal. Chases at 45 and 30 days.',
 steps:[
 {at:-90,ch:'Email',to:'owner',sub:'Lease renewal: {addr} ends {leaseend}',tpl:'Hi {first},\n\nThe lease at {addr} ends on {leaseend}. {tenant} is currently paying {rent} per week.\n\nWould you like us to offer a renewal? We will check comparable rents in {suburb} and suggest whether a review makes sense at the same time.\n\nJust reply with renew, review or chat and we will take it from there.\n\nKind regards,\n'+sig},
 {at:-75,ch:'Email',to:'tenant',sub:'Your lease at {addr}',tpl:'Hi {first},\n\nYour lease at {addr} ends on {leaseend}. The owner would like to offer you a new 12 month lease.\n\nPlease reply to let us know if you would like to renew, and we will send the paperwork through for e-signing.\n\nKind regards,\n'+sig},
 {at:-45,ch:'Task',to:'me',tpl:'Chase lease renewal for {addr} (ends {leaseend})'},
 {at:-30,ch:'SMS',to:'tenant',tpl:'Hi {first}, just checking in on the lease renewal for {addr}. It ends on {leaseend}. Can you let us know your plans this week? Thanks, {agent}'}],
 scan:()=>S.props.filter(p=>p.status==='Leased'&&p.leaseEnd&&!p.vacating).map(p=>({eid:p.id,anchor:p.leaseEnd,p}))},
{id:'insp',grp:'Tenancies',name:'Routine inspections',why:'Sends the written entry notice 14 days ahead (NSW needs at least 7 days, max 4 inspections in 12 months), reminds the day before, then prompts the owner report.',
 steps:[
 {at:-14,ch:'Email',to:'tenant',sub:'Routine inspection notice: {addr}',tpl:'Hi {first},\n\nThis is written notice of a routine inspection at {addr} on {date} between 9am and 1pm.\n\nYou do not need to be home. We will take a few photos of the condition of the property for the owner. Please let us know about any maintenance you would like us to look at.\n\nKind regards,\n'+sig},
 {at:-1,ch:'SMS',to:'tenant',tpl:'Hi {first}, reminder that we are doing the routine inspection at {addr} tomorrow ({date}) between 9am and 1pm. Thanks, {agent}'},
 {at:2,ch:'Task',to:'me',tpl:'Send inspection report and photos for {addr} to {owner}, then book the next inspection'}],
 scan:()=>S.props.filter(p=>p.status==='Leased'&&p.nextInsp).map(p=>({eid:p.id,anchor:p.nextInsp,p}))},
{id:'review',grp:'Tenancies',name:'Annual rent review',why:'NSW allows one increase every 12 months with 60 days written notice, so this starts 70 days before the anniversary.',
 steps:[
 {at:-70,ch:'Email',to:'owner',sub:'Rent review: {addr}',tpl:'Hi {first},\n\nIt has been almost 12 months since the last rent change at {addr} ({rent} per week). Rents in {suburb} have been moving, and we would like to review it.\n\nShall we prepare a market comparison and recommend a figure? Any increase needs 60 days written notice to the tenant.\n\nKind regards,\n'+sig},
 {at:-62,ch:'Task',to:'me',tpl:'Agree new rent with {owner} and serve 60 day rent increase notice: {addr}'}],
 scan:()=>S.props.filter(p=>p.status==='Leased'&&p.lastIncrease).map(p=>({eid:p.id,anchor:add(p.lastIncrease,365),p}))},
{id:'bond',grp:'Tenancies',name:'Bond lodgement',why:'Bond must be lodged with NSW Fair Trading (Rental Bonds Online) within 10 working days of receipt.',
 steps:[{at:2,ch:'Task',to:'me',tpl:'Lodge bond for {tenant} at {addr} via Rental Bonds Online (10 working day limit)'}],
 scan:()=>S.props.filter(p=>p.status==='Leased'&&p.leaseStart&&!p.bondLodged).map(p=>({eid:p.id,anchor:p.leaseStart,p}))},
{id:'smoke',grp:'Compliance',name:'Smoke alarm checks',why:'Annual smoke alarm compliance with tenant access arranged automatically.',
 steps:[
 {at:-30,ch:'Task',to:'me',tpl:'Book smoke alarm compliance check at {addr} (due {date})'},
 {at:-21,ch:'SMS',to:'tenant',tpl:'Hi {first}, our electrician will be in touch to book the yearly smoke alarm check at {addr}. It takes about 15 minutes. Thanks, {agent}'}],
 scan:()=>S.props.filter(p=>p.smokeDue).map(p=>({eid:p.id,anchor:p.smokeDue,p}))},
{id:'ins',grp:'Compliance',name:'Landlord insurance renewal',why:'Reminds owners 30 days before landlord insurance lapses.',
 steps:[{at:-30,ch:'Email',to:'owner',sub:'Landlord insurance renewal: {addr}',tpl:'Hi {first},\n\nYour landlord insurance for {addr} is due for renewal on {date}. Could you send us the new certificate of currency once renewed so we keep your file up to date?\n\nKind regards,\n'+sig}],
 scan:()=>S.props.filter(p=>p.insDue).map(p=>({eid:p.id,anchor:p.insDue,p}))},
{id:'vacate',grp:'Tenancies',name:'Tenant vacating',why:'When a tenant gives notice, asks the owner to re-lease or sell (a free sales appraisal), lists the property and runs the outgoing inspection.',
 steps:[
 {at:-21,ch:'Email',to:'owner',sub:'Your tenant is moving out of {addr}',tpl:'Hi {first},\n\n{tenant} has given notice and will vacate {addr} on {date}.\n\nWe can start advertising for a new tenant straight away at around {rent} per week. If you have thought about selling, this is the best time to do it, with the property empty and presenting well. We are happy to do a free sales appraisal so you can compare both options.\n\nShall we re-lease, or book the appraisal?\n\nKind regards,\n'+sig},
 {at:-20,ch:'Task',to:'me',tpl:'Advertise {addr} for lease: photos, listing, open home times'},
 {at:-1,ch:'SMS',to:'tenant',tpl:'Hi {first}, reminder that keys for {addr} are due back by 5pm on {date}. We will do the outgoing inspection the next morning. Thanks, {agent}'},
 {at:1,ch:'Task',to:'me',tpl:'Outgoing inspection at {addr}, then bond claim'}],
 scan:()=>S.props.filter(p=>p.vacating).map(p=>({eid:p.id,anchor:p.vacating,p}))},
{id:'vacancy',grp:'Tenancies',name:'Vacancy updates',why:'Keeps owners informed while a property is empty, with a price feedback step at 2 and 4 weeks.',ladder:1,
 steps:[
 {at:7,ch:'SMS',to:'owner',tpl:'Hi {first}, week one update on {addr}: we have had steady enquiry and are running opens this week. Full report to come. {agent}'},
 {at:14,ch:'Email',to:'owner',sub:'Two week update: {addr}',tpl:'Hi {first},\n\n{addr} has now been available for {days} days at {rent} per week. Here is what we are hearing from enquiries and inspections, and our recommendation to get it leased quickly.\n\n(Add feedback here)\n\nKind regards,\n'+sig},
 {at:28,ch:'Email',to:'owner',sub:'Price review: {addr}',tpl:'Hi {first},\n\n{addr} has been vacant for {days} days. Each extra week empty costs about {rent}. We recommend adjusting the advertised rent to attract applications this week. Happy to talk it through.\n\nKind regards,\n'+sig}],
 scan:()=>S.props.filter(p=>p.status==='Vacant'&&p.vacantSince).map(p=>({eid:p.id,anchor:p.vacantSince,p}))},
{id:'maint',grp:'Maintenance',name:'Maintenance follow up',why:'Nudges the tradie at 2 days, updates the tenant at 4, escalates to you at 7.',ladder:1,
 steps:[
 {at:2,ch:'SMS',to:'tradie',tpl:'Hi, Sole Real Estate here. Could you update us on the job at {addr}: {job}? When are you booked in? Thanks, {agent}'},
 {at:4,ch:'SMS',to:'tenant',tpl:'Hi {first}, update on {job} at {addr}: we have chased the tradie and will confirm a time shortly. Thanks for your patience. {agent}'},
 {at:7,ch:'Task',to:'me',tpl:'Escalate: {job} at {addr} open {days} days. Call the tradie or reassign'}],
 scan:()=>S.jobs.filter(j=>j.status==='Open'&&j.opened).map(j=>({eid:j.id,anchor:j.opened,p:P(j.prop),j}))},
{id:'mgmtLead',marketing:1,grp:'New business',name:'Landlord lead nurture',why:'Every new landlord enquiry gets a six touch sequence over 45 days. Moving the deal to a new stage restarts it.',ladder:1,
 steps:[
 {at:0,ch:'SMS',to:'contact',tpl:'Hi {first}, thanks for reaching out to Sole Real Estate about managing your property. I will call you shortly. In the meantime, what is the best time to chat? {agent}'},
 {at:2,ch:'Email',to:'contact',sub:'How we manage properties at Sole',tpl:'Hi {first},\n\nGreat to connect. Here is how we look after landlords across South West Sydney:\n\n- Rent reviewed every year so you never fall behind the market\n- Arrears followed up from day 3, not day 14\n- Routine inspections with photo reports\n- One point of contact who answers the phone\n\nI would love to give you a free rental appraisal on {title}. When suits?\n\nKind regards,\n'+sig},
 {at:5,ch:'SMS',to:'contact',tpl:'Hi {first}, just following up on your property. Happy to pop by for a free rental appraisal this week if that helps. {agent}'},
 {at:10,ch:'Email',to:'contact',sub:'What your property could rent for',tpl:'Hi {first},\n\nI have been watching leasing activity near you. Similar homes have leased quickly at strong rents in the last month. I can put a written appraisal together for you, no obligation.\n\nKind regards,\n'+sig},
 {at:21,ch:'SMS',to:'contact',tpl:'Hi {first}, still happy to help with your property whenever you are ready. Switching agents is easy, we handle all the paperwork. {agent}, Sole Real Estate'},
 {at:45,ch:'Email',to:'contact',sub:'Checking in',tpl:'Hi {first},\n\nJust checking in. If now is not the right time, no problem at all. I will send the occasional market update so you know where rents are heading.\n\nKind regards,\n'+sig}],
 scan:()=>S.deals.filter(d=>d.pipe==='mgmt'&&['Enquiry','Appraisal booked','Proposal sent'].includes(d.stage)).map(d=>({eid:d.id+'-'+d.stage.replace(/\W/g,''),anchor:d.stageAt,d,c:d.contact}))},
{id:'salesLead',marketing:1,grp:'New business',name:'Sales appraisal follow up',why:'After a sales appraisal: summary at day 3, market updates until they list.',ladder:1,
 steps:[
 {at:0,ch:'SMS',to:'contact',tpl:'Hi {first}, thanks for having me through today. I will have your written appraisal to you within 48 hours. {agent}'},
 {at:3,ch:'Email',to:'contact',sub:'Your appraisal: {title}',tpl:'Hi {first},\n\nThanks again for your time. Attached is your appraisal with recent comparable sales and our recommended marketing plan.\n\nHappy to answer any questions.\n\nKind regards,\n'+sig},
 {at:7,ch:'SMS',to:'contact',tpl:'Hi {first}, did you get a chance to look over the appraisal? Happy to run through it on the phone. {agent}'},
 {at:14,ch:'Email',to:'contact',sub:'Market update for your area',tpl:'Hi {first},\n\nHere is what has sold near you in the last fortnight and what it means for your home.\n\n(Add recent sales)\n\nKind regards,\n'+sig},
 {at:30,ch:'SMS',to:'contact',tpl:'Hi {first}, {agent} here. Buyer demand is still strong in your area. Let me know if you would like an updated price guide.'}],
 scan:()=>S.deals.filter(d=>d.pipe==='sales'&&d.stage==='Appraisal').map(d=>({eid:d.id,anchor:d.stageAt,d,c:d.contact}))},
{id:'vendor',grp:'New business',name:'Weekly vendor report',why:'Every 7 days while listed, prompts the vendor campaign report.',
 steps:[7,14,21,28,35,42].map(a=>({at:a,ch:'Email',to:'contact',sub:'Week {week} campaign report: {title}',tpl:'Hi {first},\n\nHere is your week {week} update: enquiries, inspections, feedback and our advice for next week.\n\n(Add numbers)\n\nKind regards,\n'+sig})),
 scan:()=>S.deals.filter(d=>d.pipe==='sales'&&['Listed','Under offer'].includes(d.stage)).map(d=>({eid:d.id,anchor:d.stageAt,d,c:d.contact}))},
{id:'leaseLead',marketing:1,grp:'Leasing',name:'Rental applicant follow up',why:'Thanks enquirers, sends the apply link after inspecting and checks in on day 3.',ladder:1,
 steps:[
 {at:0,ch:'SMS',to:'contact',tpl:'Hi {first}, thanks for your interest in {title}. Next open home is this Saturday. Reply YES and we will add you to the list. Sole Real Estate'},
 {at:1,ch:'SMS',to:'contact',tpl:'Hi {first}, thanks for inspecting {title}. If you would like to apply, reply APPLY and we will send the link. Applications are being reviewed now. {agent}'},
 {at:3,ch:'SMS',to:'contact',tpl:'Hi {first}, still interested in {title}? Happy to answer any questions or book a second look. {agent}'}],
 scan:()=>S.deals.filter(d=>d.pipe==='lease'&&['Enquiry','Inspected'].includes(d.stage)).map(d=>({eid:d.id+'-'+d.stage,anchor:d.stageAt,d,c:d.contact}))},
{id:'appCheck',grp:'Leasing',name:'Application processing',why:'Reference checks the day an application lands, then an update to the applicant.',
 steps:[
 {at:0,ch:'Task',to:'me',tpl:'Check references and ID for {name} ({title}), then send to owner'},
 {at:2,ch:'SMS',to:'contact',tpl:'Hi {first}, quick update: your application for {title} is with the owner now. We expect an answer within 24 hours. {agent}'}],
 scan:()=>S.deals.filter(d=>d.pipe==='lease'&&d.stage==='Applied').map(d=>({eid:d.id,anchor:d.stageAt,d,c:d.contact}))},
{id:'bday',marketing:1,grp:'Relationships',name:'Birthday messages',why:'A short personal SMS on birthdays.',
 steps:[{at:0,ch:'SMS',to:'contact',tpl:'Happy birthday {first}! Hope you have a great day. From all of us at Sole Real Estate'}],
 scan:()=>S.contacts.filter(c=>c.birthday&&c.birthday.length>=5).map(c=>{let a=T.slice(0,4)+'-'+c.birthday.slice(-5);if(diff(a,T)>21)a=add(a,365);return{eid:c.id,anchor:a,c:c.id}})},
{id:'anniv',marketing:1,grp:'Relationships',name:'Home anniversary',why:'One year after settlement: an anniversary note with an updated value and an offer to manage or appraise.',
 steps:[{at:0,ch:'Email',to:'contact',sub:'Happy home anniversary',tpl:'Hi {first},\n\nIt is a year since settlement on {title}. Congratulations!\n\nValues around you have moved in that time. If you would like a free updated appraisal, or are thinking about renting it out, I am happy to help.\n\nKind regards,\n'+sig}],
 scan:()=>S.deals.filter(d=>d.pipe==='sales'&&d.stage==='Settled'&&d.settled).map(d=>{let a=T.slice(0,4)+d.settled.slice(4);if(diff(a,T)>21)a=add(a,365);return{eid:d.id,anchor:a,d,c:d.contact}})},
{id:'warm',marketing:1,grp:'Relationships',name:'Keep in touch',why:'Owners, vendors and past clients with no contact for 90 days get a check in.',maxLate:60,
 steps:[{at:90,ch:'SMS',to:'contact',tpl:'Hi {first}, just checking in from Sole Real Estate to see how everything is going. Anything I can help with? {agent}'}],
 scan:()=>S.contacts.filter(c=>['Owner','Vendor','Past client','Buyer'].includes(c.type)&&c.lastTouch).map(c=>({eid:c.id,anchor:c.lastTouch,c:c.id}))}
];
const WF=[
 {id:'wfSigned',name:'Landlord signs',why:'Landlord lead moves to Signed: creates the property record, marks them an Owner and adds the onboarding checklist.'},
 {id:'wfListed',name:'Property listed for sale',why:'Sales deal moves to Listed: adds the campaign checklist and starts weekly vendor reports.'},
 {id:'wfSettled',name:'Sale settles',why:'Sales deal moves to Settled: marks them a Past client and starts the yearly home anniversary.'},
 {id:'wfLeased',name:'Lease signed',why:'Applicant moves to Lease signed: fills in the property (tenant, dates, first inspection at 3 months) which starts bond, inspection and renewal automations.'}
];
const PIPES={mgmt:{n:'Landlord leads',st:['Enquiry','Appraisal booked','Proposal sent','Signed','Lost'],val:'Fee $/yr'},sales:{n:'Sales',st:['Appraisal','Listed','Under offer','Exchanged','Settled','Lost'],val:'Price'},lease:{n:'Leasing',st:['Enquiry','Inspected','Applied','Approved','Lease signed','Declined'],val:'Rent $/wk'}};
const TYPES=['Owner','Tenant','Lead','Vendor','Buyer','Applicant','Past client','Tradie','Other'];
const rcfg=id=>(S.cfg.rules||{})[id]||{};
const ruleOn=id=>rcfg(id).on!==false;
const ruleMode=id=>rcfg(id).mode||'review';
const wfOn=id=>(S.cfg.wf||{})[id]!==false;

function vars(x,step){
  const p=x.p,d=x.d,j=x.j;
  const ten=p?C(p.tenant):null,own=p?C(p.owner):null,con=x.c?C(x.c):null,trd=j?C(j.tradie):null;
  const who={tenant:ten,owner:own,contact:con,tradie:trd,me:null}[step.to];
  const days=x.rid==='arrears'?diff(p.paidTo,T):diff(x.anchor,T);
  return {who,v:{first:first(who?.name),name:con?.name||who?.name||'',addr:p?p.addr+', '+p.suburb:'',suburb:p?.suburb||'',rent:p?money(p.rent):'',tenant:ten?.name||'the tenant',owner:own?.name||'the owner',paidto:p?.paidTo?fmt(p.paidTo):'',leaseend:p?.leaseEnd?fmt(p.leaseEnd):'',date:fmt(x.anchor),days:Math.max(0,days),owed:p?money(p.rent/7*Math.max(0,diff(p.paidTo||T,T))):'',job:j?.desc||'',title:d?.title||'',week:Math.max(1,Math.round(step.at/7)),agent:S.cfg.agent||'The Sole team'}};
}
const fill=(t,v)=>String(t||'').replace(/\{(\w+)\}/g,(m,k)=>v[k]??m);
function queue(t){
  T=t||today();
  const out=[];
  for(const r of RULES){
    if(!ruleOn(r.id))continue;
    let xs=[];try{xs=r.scan()}catch(e){continue}
    for(const x of xs){
      if(!x.anchor)continue;x.rid=r.id;
      const items=r.steps.map((s,i)=>({r,s,i,x,due:add(x.anchor,s.at),key:(r.id+':'+x.eid+':'+x.anchor+':'+i)}));
      let cand=items.filter(it=>(!S.msgs[it.key]||S.msgs[it.key].status==='failed')&&it.due>=add(T,-(r.maxLate||10))&&it.due<=add(T,14));
      if(r.ladder){const due=cand.filter(it=>it.due<=T);if(due.length>1)cand=cand.filter(it=>it.due>T||it===due[due.length-1])}
      for(const it of cand){
        const tpl=(S.cfg.tpl||{})[r.id+'.'+it.i]??it.s.tpl,sub=(S.cfg.sub||{})[r.id+'.'+it.i]??it.s.sub;
        const {who,v}=vars(x,it.s);
        if(it.s.to!=='me'&&!who)continue;
        it.who=who;it.body=fill(tpl,v);it.sub=sub?fill(sub,v):'';it.mode=ruleMode(r.id);
        it.contact=who?.id||(x.c)||'';it.marketing=!!r.marketing;it.failed=S.msgs[it.key]?.status==='failed'?S.msgs[it.key]:null;it.prop=x.p?.id||'';
        out.push(it);
      }
    }
  }
  return out.sort((a,b)=>a.due<b.due?-1:a.due>b.due?1:0);
}

return {RULES,WF,PIPES,TYPES,queue,ruleOn,ruleMode,wfOn,fill,today,p2,ds,pd,add,diff,fmt,fmtY,money,uid,first,C,P,nm,get T(){return T}};
}
root.SoleEngine={create};
})(typeof window!=='undefined'?window:globalThis);
