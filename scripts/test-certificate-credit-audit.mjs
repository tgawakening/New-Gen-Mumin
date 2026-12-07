import test from 'node:test';
import assert from 'node:assert/strict';
import {certificateCreditReport} from './lib/certificate-credit-audit.mjs';
const students=['a','b','c'].map((id,index)=>({id,houseMembership:{houseId:index===2?'other-house':'house',qabilaGroup:index===2?'Qabila Banu Hashim':'Qabila Banu Asad'}}));
const award={id:'group',studentId:'a',secondStudentId:'b',additionalRecipients:[{studentId:'c'}],isPublic:true,revokedAt:null,featuredWeek:'2026-09-28',awardedAt:new Date('2026-10-29')};
const credits=students.map(student=>({studentId:student.id,houseId:student.houseMembership.houseId,sourceId:'group',sourceType:'RECOGNITION_MUMIN_OF_WEEK',points:50}));
test('audit includes third-plus children, per-Qabila totals and original week',()=>{
 const report=certificateCreditReport(award,credits,students);
 assert.equal(report.status,'OK');assert.equal(report.expectedShares.length,3);
 assert.deepEqual(report.byQabila,[{qabila:'Qabila Banu Asad',points:100},{qabila:'Qabila Banu Hashim',points:50}]);
 assert.equal(report.featuredWeek,'2026-09-28');
});
test('audit reports missing, misplaced or unassigned shares without changing any inputs',()=>{
 assert.equal(certificateCreditReport(award,credits.slice(0,2),students).status,'CREDIT_MISMATCH');
 assert.equal(certificateCreditReport(award,credits.map(row=>({...row,houseId:'wrong'})),students).status,'CREDIT_MISMATCH');
 assert.equal(certificateCreditReport(award,credits,students.slice(0,2)).status,'UNASSIGNED_CHILD');
 assert.equal(certificateCreditReport({...award,isPublic:false},credits,students).status,'PRIVATE_OR_REVOKED_HAS_CREDIT');
 assert.equal(credits[0].points,50);
});
test('Mum family shares reconcile equally across all owned children; unresolved families are explicit',()=>{
 const mum={...award,parentId:'parent',pointsStudentId:null};
 const rows=credits.map(row=>({...row,sourceType:'PARENT_RECOGNITION_MUM_OF_WEEK'}));
 assert.equal(certificateCreditReport(mum,rows,students,['a','b','c']).status,'OK');
 assert.equal(certificateCreditReport(mum,[],students).status,'UNRESOLVED_FAMILY');
});

test('legacy aliases for one Qabila combine into the same 150-point total',()=>{
 const same=students.map(student=>({...student,houseMembership:{...student.houseMembership,qabilaGroup:'Boys Qabila A'}}));
 const report=certificateCreditReport(award,credits,same);
 assert.equal(report.status,'OK');
 assert.deepEqual(report.byQabila,[{qabila:'Qabila Banu Hashim',points:150}]);
 const unknown=students.map(student=>({...student,houseMembership:{...student.houseMembership,qabilaGroup:'Unknown'}}));
 assert.equal(certificateCreditReport(award,credits,unknown).status,'UNASSIGNED_CHILD');
});
