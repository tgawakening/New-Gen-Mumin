import assert from 'node:assert/strict';
import test from 'node:test';
import {familyLearnerAccess} from '../src/lib/auth/family-learner-access.ts';
function permitted(where, child){
 if(where.id?.in?.length===0)return false;
 if(child.status!==where.user?.status)return false;
 if(where.userId)return child.userId===where.userId;
 return where.OR.some(branch=>branch.parents?child.parents.includes(branch.parents.some.parent.userId):branch.enrollments?child.enrollments.some(row=>row.parent===branch.enrollments.some.parent.userId&&branch.enrollments.some.status.in.includes(row.status)):child.registrations.some(row=>row.parent===branch.registrationStudents.some.registration.parentProfile.userId&&branch.registrationStudents.some.registration.status.in.includes(row.status)));
}
const empty={status:'ACTIVE',userId:'child-user',parents:[],enrollments:[],registrations:[]};
test('recorded parent links, active enrolment ownership and paid converted registrations each establish ownership',()=>{
 const where=familyLearnerAccess({id:'owner',role:'PARENT'});
 assert.ok(permitted(where,{...empty,parents:['owner']}));
 assert.ok(permitted(where,{...empty,enrollments:[{parent:'owner',status:'ACTIVE'}]}));
 assert.ok(permitted(where,{...empty,registrations:[{parent:'owner',status:'CONVERTED'}]}));
});
test('other families, draft registrations, cancelled-only ownership and inactive students remain blocked',()=>{
 const where=familyLearnerAccess({id:'owner',role:'PARENT'});
 for(const child of [{...empty,parents:['other']},{...empty,enrollments:[{parent:'owner',status:'CANCELLED'}]},{...empty,registrations:[{parent:'owner',status:'DRAFT'}]},{...empty,parents:['owner'],status:'SUSPENDED'}])assert.equal(permitted(where,child),false);
 assert.equal(permitted(familyLearnerAccess({id:'other',role:'STUDENT'}),empty),false);
 assert.equal(permitted(familyLearnerAccess({id:'admin',role:'ADMIN'}),empty),false);
 assert.ok(permitted(familyLearnerAccess({id:'child-user',role:'STUDENT'}),empty));
});
