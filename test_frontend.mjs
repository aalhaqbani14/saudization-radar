import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const cache=new Map();
const fetch=async path=>{
 if(!path.startsWith('data/')||!path.endsWith('.json'))throw Error('Unexpected data request: '+path);
 const d=JSON.parse(fs.readFileSync(path,'utf8'));
 return {ok:true,json:async()=>d};
};
const context={window:{},fetch,console,Promise};
vm.runInNewContext(fs.readFileSync('assets/workforce-model.js','utf8'),context,{filename:'assets/workforce-model.js'});
const wf=context.window.SalicWorkforce;
assert.ok(wf);
await wf.load();
const mapping=JSON.parse(fs.readFileSync('data/guide-matching.json','utf8'));
const roster=JSON.parse(fs.readFileSync('data/salic-workforce.json','utf8'));
const byTitle=new Map(roster.rows.map(r=>[r[0],r]));
const expected=mapping.decisions.map(d=>{
 const counts=d.matchedRoles.map(r=>byTitle.get(r.title)||[r.title,0,0]);
 const total=counts.reduce((n,r)=>n+r[1],0),saudi=counts.reduce((n,r)=>n+r[2],0);
 const status=total===0?'no-match':d.grouped?'manual':total<d.min?'threshold':d.id==='finance'?'future':'estimate';
 const gap=['estimate','future'].includes(status)?Math.max(0,(d.rounding==='nearest'?Math.round(total*d.percent/100):Math.ceil(total*d.percent/100))-saudi):null;
 return [d.id,total,saudi,gap,status];
});
for(const [id,total,saudi,gap,status] of expected){
 const g=wf.group(id);
 assert.equal(g.total,total,id+' total');
 assert.equal(g.saudi,saudi,id+' Saudi');
 assert.equal(g.gap,gap,id+' estimated gap');
 assert.equal(g.status,status,id+' status');
}
// Organizational category does not mean this profession is targeted by decision 132249.
const otherSupport=wf.related('admin');
assert.equal(wf.organizationalCategory('أخصائي إداري'),'admin');
assert.equal(wf.titleIds('أخصائي إداري').includes('admin'),false);
const specialist=byTitle.get('أخصائي إداري');
assert.equal(otherSupport.length,specialist?1:0);
if(specialist){
 assert.equal(otherSupport[0].total,specialist[1]);
 assert.equal(otherSupport[0].saudi,specialist[2]);
}
assert.equal(wf.group('admin').total,expected.find(r=>r[0]==='admin')[1],'Decision denominator excludes administrative specialists');
assert.equal(wf.group('admin').gap,expected.find(r=>r[0]==='admin')[3],'Non-target specialists must not affect the gap');
const html=wf.render('admin');
if(specialist){
 assert.ok(html.includes('أخصائي إداري'),'Administrative specialists must appear in support group table');
 assert.ok(html.includes('غير مشمولة بقرار التوطين'),'Explicit exclusion label required');
}
const known=Object.fromEntries(mapping.decisions.map(x=>[x.id,x]));
assert.equal(known.sales.matchedRoles.find(x=>x.title==='وسيط سلع مستقبلية').code,'332401');
assert.equal(known.marketing.minimumEligibleSaudiWage,5500);
assert.equal(known.legal.percent,70);
assert.equal(known.ict.grouped,true);
assert.equal(known.ict.matchedRoles.find(x=>x.title==='مهندس حاسب آلي').code,'215204');
assert.ok(wf.titleIds('مهندس حاسب آلي').includes('ict'),'Computer engineer remains covered by ICT mapping');
assert.ok(!wf.titleIds('مهندس حاسب آلي').includes('engineers'),'Computer engineer must not be counted as generic engineering');
assert.ok(!Object.keys(wf.names).includes('engineers'),'SALIC must not display an unsupported generic engineering workforce group');
assert.equal(known.admin.relatedNonTargetRoles[0].title,'أخصائي إداري');
assert.equal(known.admin.relatedNonTargetRoles[0].decisionApplicable,false);
assert.equal(known.admin.matchedRoles.some(r=>r.title==='أخصائي إداري'),false);
const verifiedLinks=JSON.parse(fs.readFileSync('data/guide-pdf-sources.json','utf8')).sources;
const sourceById=new Map(verifiedLinks.map(x=>[x.id,x.url]));
for(const id of ['procurement','marketing','sales','legal','ict']){
  assert.equal(known[id].sourceUrl,sourceById.get(id),'Official occupation evidence must point to verified direct PDF: '+id);
}
for(const decision of mapping.decisions){
  assert.ok(decision.qiwaVerification.includes('لم تُستلم'),'Source-code evidence must distinguish official guide from Qiwa');
  assert.ok(decision.matchedRoles.every(r=>r.referenceCodeSource==='official_procedural_guide'&&r.employeeQiwaCodeVerified===false),'No invented employee Qiwa matches');
}
assert.ok(mapping.decisions.reduce((n,d)=>n+d.matchedRoles.length,0)>=45,'Preserve existing guide references, including finance');
assert.equal(known.finance.percent,50);
assert.equal(known.ict.matchedRoles.find(x=>x.title==='محلل قاعدة بيانات').code,'252103');
assert.equal(known.ict.matchedRoles.find(x=>x.title==='فني دعم تقنية معلومات').code,'351201');
const auditPage=fs.readFileSync('guide-audit.html','utf8');
assert.ok(auditPage.includes('حالة رمز الموظف في قوى'));
assert.ok(auditPage.includes('غير متحقق — يلزم إثبات قوى'));

const pdfPage=fs.readFileSync('guide-changes.html','utf8');
const pdfRegistry=JSON.parse(fs.readFileSync('data/guide-pdf-sources.json','utf8'));
assert.equal(pdfRegistry.sources.length,16,'Sixteen valid official PDF sources must remain monitored');
assert.ok(!pdfRegistry.sources.some(s=>['project','housing','education'].includes(s.id)),'Restricted documents must not have public PDF snapshots');
assert.ok(pdfRegistry.sources.find(s=>s.id==='beauty')?.title.includes('مسودة'),'Draft source must remain visibly identified');
assert.ok(!('excludedFromPublicTextSnapshots' in pdfRegistry),'Do not publish internal PDF exception narratives');
assert.ok(!pdfPage.includes('id="excluded"'),'Do not show a public exception panel');
assert.ok(!pdfPage.includes('Classification: Strict'),'Do not expose internal document classification on public page');
assert.ok(!pdfPage.includes('لا تُحفظ نسخة نصية في GitHub'),'Keep implementation details off the public site');
assert.ok(pdfPage.includes('سجل الفروقات المكتشفة'),'Preserve functional comparison page');
assert.ok(JSON.parse(fs.readFileSync('data/decisions.json','utf8')).decisions.some(d=>d.id==='project'),'Project-management decision remains available elsewhere in radar');
const before=wf.getRows();
wf.setRows([['محلل نظم المعلومات',5,3]],null);
assert.equal(wf.group('ict').total,5,'Absent reference roles contribute no employees');
wf.setRows([['محلل نظم المعلومات',5,3],['محلل قاعدة بيانات',2,1],['فني دعم تقنية معلومات',1,1]],null);
assert.equal(wf.group('ict').total,8,'Returning reference roles count automatically');
assert.equal(wf.group('ict').saudi,5);
wf.setRows([['مساعد إداري',3,2],['أخصائي إداري',17,15]],null);
assert.equal(wf.group('admin').total,3,'Non-target specialist remains outside decision');
assert.equal(wf.group('admin').gap,1);
wf.setRows([['أخصائي مشتريات',3,0]],null);
assert.equal(wf.group('procurement').needed,2,'3 workers at 70% rounds to 2, not 3');
wf.setRows([['أخصائي قانوني',3,0]],null);
assert.equal(wf.group('legal').needed,2);
wf.setRows(before.map(x=>[x.title,x.total,x.saudi]),null);
console.log('PASS: seven guide-matched groups, support-only administrative specialist, and rounding verified offline.');
