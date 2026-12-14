import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const require = createRequire(import.meta.url);
async function load(entry) {
  const result = await build({ absWorkingDir: root, entryPoints: [entry], bundle: true,
    platform: "node", format: "cjs", write: false, logLevel: "silent", plugins: [{
      name: "http", setup(builder) {
        builder.onResolve({ filter: /^@\/api\/api$/ }, () => ({ path: "http", namespace: "test" }));
        builder.onLoad({ filter: /.*/, namespace: "test" }, () => ({ loader: "js",
          contents: "export default {get:(...a)=>globalThis.davidHttp('get',...a),put:(...a)=>globalThis.davidHttp('put',...a)}" }));
      },
    }] });
  const module = { exports: {} };
  new Function("require", "module", "exports", result.outputFiles[0].text)(require, module, module.exports);
  return module.exports;
}
const { patientFormSchema: patient } = await load("src/shared/interfaces/forms/PatientFormSchema.ts");
const { evaluationFormSchema: evaluation } = await load("src/shared/interfaces/forms/EvaluationFormSchema.ts");
const { prepareFormSections } = await load("src/features/evaluations/utils/formFieldOrder.ts");
const { canEditClinicalApplication } = await load("src/features/clinical-histories/utils/clinicalEditing.ts");
const api = await load("src/features/evaluations/api/evaluationsApi.ts");
const forms = await load("src/features/evaluations/api/formSubmissionsApi.ts");
const patientTests = await load("src/features/my-appointments/api/myAppointmentsApi.ts");
const basePatient = () => ({ firstName: "Paciente", lastName: "Prueba", dni: "00000003", gender: "MALE",
  birthdate: "2000-01-01", educationLevel: "Superior", birthPlace: "Lima", occupation: "Estudiante",
  maritalStatus: "SINGLE", occupationLocation: "Lima", phoneNumber: "987654321", address: "Lima",
  districtId: "district", provinceId: "province", regionId: "region" });

test("DNI: rejects letters, short/long input and preserves leading zeroes", () => {
  for (const dni of ["ABCDEFGH", "1234567A", "1234567", "123456789", "1e234567"]) {
    assert.equal(patient.safeParse({ ...basePatient(), dni }).success, false, dni);
  }
  assert.equal(patient.parse({ ...basePatient(), dni: " 00000003 " }).dni, "00000003");
});
test("guardian fields are optional, numeric and match backend lengths", () => {
  for (const extra of [{}, {parentDni:"",parentPhoneNumber:""}, {parentDni:"00000004",parentPhoneNumber:"987654321"}]) {
    assert.equal(patient.safeParse({ ...basePatient(), ...extra }).success, true);
  }
  for (const extra of [{parentDni:"1234567A"},{parentDni:"123456789"},{parentPhoneNumber:"98765432A"},{parentPhoneNumber:"98765432"}]) {
    const result = patient.safeParse({ ...basePatient(), ...extra });
    assert.equal(result.success, false);
    assert.equal(result.error.issues[0].path[0], Object.keys(extra)[0]);
  }
  assert.equal(patient.safeParse({...basePatient(),parentDni:"00000003"}).success,false);
});
test("patient mobile validation matches national and international backend contract", () => {
  for (const phoneNumber of ["987654321", "+51987654321"]) assert.equal(patient.safeParse({...basePatient(),phoneNumber}).success,true);
  for (const phoneNumber of ["abcdefghi", "123456", "887654321"]) assert.equal(patient.safeParse({...basePatient(),phoneNumber}).success,false);
});
test("duplicate test names ignore case, surrounding/repeated whitespace and Unicode presentation", () => {
  const tests = ["  Anamnesis   Inicial ", "anamnesis inicial"].map(name=>({name,filename:"test",isNew:true}));
  const result = evaluation.safeParse({name:"Evaluación",psychologicalTests:tests});
  assert.equal(result.success,false);
  assert.deepEqual(result.error.issues[0].path,["psychologicalTests",1,"name"]);
  assert.equal(evaluation.safeParse({name:"   ",psychologicalTests:[]}).success,false);
  assert.equal(evaluation.parse({name:" Evaluación ",psychologicalTests:[{name:"Anamnesis",filename:"a",testGroupId:"version-group"}]}).psychologicalTests[0].testGroupId,"version-group");
});
test("duplicate evaluation lookup checks later pages and inactive records", async () => {
  const calls=[];
  globalThis.davidHttp=async(method,url,{params})=>{
    calls.push(params.page);
    return {data:{totalPages:2,evaluations:params.page===1?[{id:"other",name:"Otro"}]:[{id:"duplicate",name:"  Triaje  Inicial ",isActive:false}]}};
  };
  assert.equal(await api.evaluationNameExistsApi("triaje inicial"),true);
  assert.deepEqual(calls,[1,2]);
  assert.equal(await api.evaluationNameExistsApi("triaje inicial","duplicate"),false);
});
test("lookup failures and invalid catalog responses never authorize creation", async () => {
  globalThis.davidHttp=async()=>{throw new Error("network");};
  await assert.rejects(api.evaluationNameExistsApi("nuevo"),/network/);
  globalThis.davidHttp=async()=>({data:{evaluations:[]}});
  await assert.rejects(api.evaluationNameExistsApi("nuevo"),/catálogo/);
});
const field=(id,order,extra={})=>({id,order,type:"TEXT",label:id,required:false,...extra});
test("clinical identity comes first even if saved after question one, without duplicating it", () => {
  const raw=[{id:"a",title:"Sección",order:0,fields:[field("q1",0),field("history",1,{isClinicalHistory:true})]}];
  const before=JSON.stringify(raw);
  const prepared=prepareFormSections(raw);
  assert.deepEqual(prepared[0].fields.map(f=>f.id),["history","q1"]);
  assert.equal(JSON.stringify(raw),before);
});
test("history in a later subsection is reused and question ordering remains deterministic", () => {
  const raw=[{id:"b",title:"B",order:2,fields:[field("b",0)],subsections:[{id:"sub",title:"Sub",order:0,fields:[field("history",4,{isClinicalHistory:true}),field("late",2),field("early",0)]}]},
    {id:"a",title:"A",order:0,fields:[field("q",0)]}];
  const result=prepareFormSections(raw);
  assert.deepEqual(result[0].fields.map(f=>f.id),["history","q"]);
  assert.deepEqual(result[1].subsections[0].fields.map(f=>f.id),["early","late"]);
});
test("legacy answers retain their field keys when questions are sorted", () => {
  const result=prepareFormSections([{title:"Legacy",order:0,fields:[field(undefined,5,{label:"Last"}),field(undefined,0,{label:"First"})]}]);
  assert.deepEqual(result[0].fields.map(f=>f.id),["clinical_history_dni","field_2","field_1"]);
  assert.deepEqual(prepareFormSections([field("flat",0)])[0].fields.map(f=>f.id),["clinical_history_dni","flat"]);
});
test("only the assigned psychologist gets edit actions, independent of appointment closure", () => {
  assert.equal(canEditClinicalApplication("PSYCHOLOGIST","owner","owner"),true);
  for (const args of [["PSYCHOLOGIST","other","owner"],["ADMIN","owner","owner"],["INTERNAL","owner","owner"],[null,"owner","owner"],["PSYCHOLOGIST",undefined,undefined]]) {
    assert.equal(canEditClinicalApplication(...args),false);
  }
});
test("editing a recorded application uses PUT on its existing submission and document link", async () => {
  const calls=[];
  globalThis.davidHttp=async(...args)=>{calls.push(args);return {data:{id:"existing"}};};
  const responseData={triage:"Actualizado",anamnesis:"Actualizada"};
  await forms.updateFormSubmissionApi("existing-submission",{responseData});
  await patientTests.updatePatientTestApi({id:"existing-application",dataToUpdate:{documentId:"replacement"}});
  assert.deepEqual(calls,[
    ["put","/api/v1/form-submissions/existing-submission",{responseData}],
    ["put","/api/v1/patientTests/existing-application",{documentId:"replacement"}],
  ]);
  globalThis.davidHttp=async()=>{throw new Error("forbidden");};
  await assert.rejects(forms.updateFormSubmissionApi("existing-submission",{responseData}),/forbidden/);
});
