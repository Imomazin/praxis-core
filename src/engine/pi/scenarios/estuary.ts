import type { ScenarioMeta } from '../../scenario';
import type { PiConfig, PiActivityConfig } from '../types';
import { northbridgeMeta } from './northbridge';

/** Fictional industrial infrastructure investment. A materially different
 * dependency network and business case from Northbridge's clinical rollout. */
const activity = (id: string, name: string, description: string, workstream: string, pool: string, work: number, plannedFte: number, otherCost: number, predecessors: string[], extra: Partial<PiActivityConfig> = {}): PiActivityConfig =>
  ({ id, code:id, name, description, workstream, pool, work, plannedFte, otherCost, predecessors, uncertainty: { optimistic:.8, likely:1, pessimistic:1.45 }, ...extra });
export const estuaryConfig: PiConfig = {
  projectName:'Electrified Freight Terminal Programme', organisation:'Estuary Gateway Logistics', sector:'Infrastructure and energy transition',
  currency:'GBP', currencySymbol:'£', startLabel:'Investment authorisation', periodWeeks:4, periods:15,
  contingency:950000, scheduleContingencyWeeks:5, reportingBias:.12,
  pools:[
    {id:'design',name:'Engineering design',description:'Power systems, civil design and planning specialists.',ratePerWeek:2200,maxFte:18,hireLagPeriods:1},
    {id:'civil',name:'Civil works contractor',description:'Earthworks, foundations and cable trenches.',ratePerWeek:2900,maxFte:32,hireLagPeriods:2},
    {id:'grid',name:'Electrical integration partner',description:'Switchgear, charging and substation engineers.',ratePerWeek:4100,maxFte:22,hireLagPeriods:2},
    {id:'ops',name:'Terminal operations & change',description:'Terminal engineers, safety leads and supervisors.',ratePerWeek:1800,maxFte:16,hireLagPeriods:1},
  ],
  activities:[
    activity('S','Demand and design validation','Confirm fleet demand and terminal power requirements.','Design','design',32,8,45000,[]),
    activity('P','Grid connection approval','Secure agreed capacity, engineering approvals and connection conditions.','Approvals','design',60,10,125000,['S'],{signOff:{stakeholder:'utility',minSupport:-.2}}),
    activity('C','Civil surveys and enabling works','Review as-built conditions and prepare the terminal site.','Civil','civil',48,8,250000,['S']),
    activity('F','Foundations and cable routes','Construct equipment foundations and resilient cable routes.','Civil','civil',180,20,1050000,['C']),
    activity('E','Electrical equipment procurement','Fabricate switchgear and charging equipment to the approved design.','Electrical','grid',160,10,2150000,['S']),
    activity('I','Substation and charger installation','Install switchgear and chargers after civil works, equipment delivery and grid permission.','Electrical','grid',108,12,675000,['P','F','E']),
    activity('T','Operational process redesign','Design safe charging cycles around live freight activity.','Operations','ops',48,8,50000,['S']),
    activity('R','Readiness and emergency exercises','Train drivers and terminal teams; exercise incident and recovery plans.','Operations','ops',48,8,85000,['T']),
    activity('X','Integrated load and safety tests','Test charging under realistic terminal peaks and obtain operational approval.','Assurance','grid',48,8,125000,['I','R'],{signOff:{stakeholder:'safety',minSupport:-.25}}),
    activity('L','Operational commissioning','Connect live systems and hand over the first operating phase.','Commissioning','ops',24,8,90000,['X'],{goLive:true}),
    activity('H','Stabilisation and benefit tracking','Measure utilisation and operational savings against the case.','Benefits','ops',32,8,30000,['L']),
  ],
  scopeItems:[
    {id:'extra-bays',name:'Defer four premium charging bays',description:'Commission the essential bays first.',workReduction:{F:.15,E:.12,I:.12},costReduction:{F:.1,E:.15},benefitLoss:.14,stakeholderImpact:{sponsor:-.08,fleet:-.13}},
    {id:'analytics',name:'Defer predictive load optimisation',description:'Use manual scheduling during the first operational phase.',workReduction:{I:.08,T:.12},costReduction:{I:.05},benefitLoss:.08,readinessLoss:.05,stakeholderImpact:{operations:-.1}},
  ],
  threats:[
    {id:'grid-gap',name:'Firm grid capacity below the business-case assumption',category:'external',description:'The utility may approve less firm capacity than the commercial case needs; a redesign and connection revision could be necessary.',initialLevel:.38,growth:.05,materialiseAt:.72,impacts:{effort:{P:.55,I:.25},blocksGoLiveAbove:.58,materialiseCost:125000},mitigation:{name:'Joint grid load study',description:'Bring the utility and electrical designers together to confirm firm capacity and staged energisation.',cost:65000,levelReduction:.38,growthFactor:.4},rootAssumption:'grid-capacity',signals:[
      {id:'grid-1',source:'Email',text:'The utility requests a revised coincident-peak calculation rather than confirming the reservation.',minLevel:.35,reliability:.65},
      {id:'grid-2',source:'Design authority',text:'An engineer identifies a conditional load ceiling in the draft connection offer.',minLevel:.45,reliability:.7,gatedBy:{stakeholder:'utility',minTrust:.5}},
    ]},
    {id:'civil-ground',name:'Unrecorded underground utilities',category:'technical',description:'Legacy cable ducts cross the proposed foundations; site rework threatens the installation dependency.',initialLevel:.25,growth:.045,materialiseAt:.65,impacts:{effort:{C:.5,F:.45},materialiseCost:145000},mitigation:{name:'Targeted ground survey',description:'Complete intrusive investigation before the foundation work is committed.',cost:55000,levelReduction:.35,growthFactor:.45},rootAssumption:'asbuilt',signals:[
      {id:'ground-1',source:'Site visit',text:'The civil subcontractor has marked two unidentified buried ducts on the site sketch.',minLevel:.25,reliability:.6},
      {id:'ground-2',source:'Team stand-up',text:'Foundation drawings are being revised without a corresponding change request.',minLevel:.4,reliability:.65},
    ]},
    {id:'switchgear',name:'Switchgear supplier allocation pressure',category:'supplier',description:'Competing construction projects draw on the same manufacturing slot; component delays threaten the terminal installation.',initialLevel:.25,growth:.055,activeFrom:2,materialiseAt:.67,impacts:{productivity:{grid:.22},effort:{E:.4},materialiseCost:90000},mitigation:{name:'Secure factory slot and alternative components',description:'Audit supplier capacity and purchase a contractual reservation.',cost:115000,levelReduction:.32,growthFactor:.45},rootAssumption:'supplier-slot',signals:[
      {id:'supply-1',source:'Vendor report',text:'The supplier has changed its factory acceptance milestone from a date to a month.',minLevel:.25,reliability:.5},
      {id:'supply-2',source:'Corridor conversation',text:'An account director mentions another customer has requested priority production.',minLevel:.38,reliability:.7,gatedBy:{stakeholder:'contractor',minTrust:.55}},
    ]},
    {id:'fleet-demand',name:'Fleet demand and utilisation erode',category:'financial',description:'The largest fleet customer may not electrify on schedule, weakening the expected benefits even if the terminal opens.',initialLevel:.32,growth:.038,materialiseAt:.68,impacts:{adoption:.48,materialiseCost:30000},mitigation:{name:'Recontract anchor demand',description:'Secure credible commitments and revise the first-phase operating model.',cost:90000,levelReduction:.28,growthFactor:.5},rootAssumption:'fleet-commitment',signals:[
      {id:'fleet-1',source:'Steering group',text:'One customer has deferred board approval for its electric fleet order.',minLevel:.3,reliability:.65},
      {id:'fleet-2',source:'Finance',text:'Revised customer volumes do not match charging utilisation in the investment case.',minLevel:.4,reliability:.75},
    ]},
  ],
  noiseSignals:[
    {id:'n-award',source:'News',text:'A competing terminal wins an industry sustainability award.',probability:.27},
    {id:'n-traffic',source:'Status report',text:'Weekend traffic was above forecast due to a one-off event unrelated to charging.',probability:.25},
    {id:'n-invoice',source:'Finance',text:'A routine account coding query delays a small consultancy invoice.',probability:.3},
  ],
  assumptions:[
    {id:'grid-capacity',statement:'The firm electricity connection supports simultaneous peak charging at every planned bay.',owner:'Engineering director',criticality:'high',valid:false,test:{name:'Independent grid load assessment',attention:2,cost:18000,accuracy:.93},evidenceIfValid:'Firm capacity meets coincident demand.',evidenceIfInvalid:'The conditional offer cannot support all simultaneous loads; a staged connection or changed design is needed.'},
    {id:'asbuilt',statement:'The existing buried-services map is complete in the construction corridor.',owner:'Civil lead',criticality:'high',valid:false,test:{name:'Ground-penetrating survey',attention:2,cost:12000,accuracy:.91},evidenceIfValid:'Survey matches the as-built map.',evidenceIfInvalid:'Previously undocumented services cross two foundation routes.'},
    {id:'supplier-slot',statement:'The switchgear fabrication slot is contractually reserved.',owner:'Procurement lead',criticality:'high',valid:false,test:{name:'Audit manufacturing reservation',attention:1,cost:5000,accuracy:.88},evidenceIfValid:'Documented reservation confirms capacity.',evidenceIfInvalid:'The supplier has not ring-fenced the production window.'},
    {id:'fleet-commitment',statement:'Anchor fleet customers will electrify on the planned adoption curve.',owner:'Commercial director',criticality:'high',valid:false,test:{name:'Validate fleet capital commitments',attention:2,cost:8000,accuracy:.86},evidenceIfValid:'Orders and financing support the adoption profile.',evidenceIfInvalid:'Customer capital approvals lag the forecast; expected charging savings and revenue are overstated.',benefitFactorIfInvalid:.73},
    {id:'safety-staff',statement:'Terminal safety teams can be released for readiness exercises.',owner:'Operations director',criticality:'medium',valid:true,test:{name:'Confirm staffing roster',attention:1,cost:1000,accuracy:.9},evidenceIfValid:'Protected time has been confirmed.',evidenceIfInvalid:'A revised roster is required.'},
  ],
  stakeholders:[
    {id:'sponsor',name:'Mara Campbell',role:'Investment sponsor',organisation:'Estuary Gateway Logistics',description:'Owns capital approval and target benefits.',power:.95,interest:.85,initialSupport:.5,initialTrust:.55,concerns:['schedule','benefits','transparency'],behaviour:{kind:'terminate',threshold:-.5}},
    {id:'finance',name:'Alex Okafor',role:'Finance director',organisation:'Estuary Gateway Logistics',description:'Controls contingency and wants evidence of viable fleet utilisation.',power:.85,interest:.75,initialSupport:.25,initialTrust:.45,concerns:['cost','benefits','transparency'],behaviour:{kind:'withhold-contingency',threshold:-.1}},
    {id:'utility',name:'Sofia Jensen',role:'Grid connection manager',organisation:'Distribution network operator',description:'Protects network reliability and will not sign off unverified loads.',power:.9,interest:.6,initialSupport:.2,initialTrust:.4,concerns:['safety','quality','transparency'],behaviour:{kind:'withhold-signoff',threshold:-.2}},
    {id:'safety',name:'Farah Malik',role:'Terminal safety lead',organisation:'Estuary Gateway Logistics',description:'Owns operational commissioning readiness.',power:.8,interest:.9,initialSupport:.4,initialTrust:.5,concerns:['safety','quality','workload'],behaviour:{kind:'withhold-signoff',threshold:-.25}},
    {id:'contractor',name:'Ewan Reid',role:'Electrical contractor director',organisation:'Integration partner',description:'Balances contractual commitments against supplier constraints.',power:.55,interest:.8,initialSupport:.45,initialTrust:.4,concerns:['scope','schedule','cost']},
    {id:'fleet',name:'Nadia Mensah',role:'Anchor fleet customer',organisation:'Fleet operator',description:'Wants cost certainty before committing its vehicle investment.',power:.7,interest:.85,initialSupport:.25,initialTrust:.45,concerns:['benefits','schedule','cost']},
    {id:'operations',name:'Ben Hughes',role:'Terminal operations director',organisation:'Estuary Gateway Logistics',description:'Must keep freight moving during installation and after opening.',power:.65,interest:.95,initialSupport:.3,initialTrust:.5,concerns:['workload','quality','benefits'],behaviour:{kind:'escalate',threshold:-.35}},
  ],
  changeRequests:[
    {id:'cr-storage',title:'Add on-site battery storage',description:'Engineering proposes a battery buffer to manage peak loads, requiring extra installation effort and capital.',raisedBy:'utility',period:4,effects:{workIncrease:{P:.18,I:.2},otherCostIncrease:{E:480000},benefitChange:.08},onApprove:{utility:.22,finance:-.2,sponsor:.08},onReject:{utility:-.15}},
    {id:'cr-bays',title:'Defer premium bays',description:'Finance asks for a smaller first phase while customer commitments are tested.',raisedBy:'finance',onEvent:'customer-review',effects:{removesScope:'extra-bays'},onApprove:{finance:.2,sponsor:-.05},onReject:{finance:-.2}},
  ],
  benefits:{description:'Monetised charging revenue, reduced terminal fuel consumption and operating savings; exposed to fleet uptake.',perPeriodAtFullAdoption:475000,appraisalPeriods:65,discountRatePerPeriod:.006,initialAdoption:.25,adoptionCeiling:.92,rampRate:.16},
  goLive:{baseIncidentProbability:.09,incidentCost:340000,incidentAdoptionLoss:.18},
  governance:{independentReviewCost:55000,replaceSupplierCost:420000,replaceSupplierPool:'grid',replaceSupplierThreats:['switchgear'],phasedExtraWork:{L:.5,H:.35},readinessProgrammeCost:95000,terminationCost:275000},
  events:[
    {id:'customer-review',title:'Anchor customer investment review',description:'The largest fleet customer asks to renegotiate its vehicle rollout timetable.',kind:'scheduled',trigger:{period:5},effects:[{target:'threat:fleet-demand.level',op:'add',value:.14,duration:1},{target:'stakeholder:finance.support',op:'add',value:-.12,duration:1}],visibility:'public',tone:'warning'},
    {id:'storm',title:'Severe weather interrupts groundworks',description:'The exposed terminal site loses a period of civil productivity.',kind:'probabilistic',trigger:{probability:.2,fromPeriod:3,toPeriod:8},effects:[{target:'pool:civil.productivity',op:'multiply',value:.68,duration:1}],visibility:'public',tone:'warning',tags:['advanced']},
    {id:'grid-audit',title:'Grid operator requests independent assurance',description:'The utility raises its concerns about unverified charging loads.',kind:'instructor',trigger:{},effects:[{target:'threat:grid-gap.level',op:'add',value:.2,duration:1}],visibility:'public',tone:'critical'},
    {id:'terminal-peak',title:'Unexpected freight peak',description:'Operations temporarily redirects readiness staff to live terminal work.',kind:'instructor',trigger:{},effects:[{target:'pool:ops.productivity',op:'multiply',value:.6,duration:2}],visibility:'public',tone:'warning'},
  ],
};
export const estuaryMeta: ScenarioMeta = {
  id:'pi-estuary',version:1,lab:'pi',title:'Estuary Gateway Logistics',subtitle:'Electrify the terminal without losing the investment case',
  summary:'Lead a capital-intensive freight terminal programme. Investigate uncertain grid capacity, hidden construction constraints, supplier allocation and weakening customer commitments. Delivery alone cannot guarantee the investment remains justified.',
  organisation:'Estuary Gateway Logistics (fictional)',industry:'Infrastructure and energy transition',region:'Europe',country:'United Kingdom (fictional organisation)',
  disciplines:['Project intelligence','Infrastructure','Programme governance','Investment appraisal','Operations'],
  defaultDifficulty:'advanced',periodsLabel:'15 four-week periods',estimatedMinutes:150,
  learningObjectives:['Evaluate critical paths and shared resource constraints in physical infrastructure.','Distinguish technical approval from strategic and commercial viability.','Test four important investment assumptions before committing capital.','Decide whether to rescope, phase, renegotiate or terminate as the business case changes.','Separate benefits from construction completion and critically inspect reported progress.'],
  participantBrief:['You direct an electrified freight-terminal programme. It must support the existing logistics operation while its infrastructure is built.','The investment relies on a sufficiently firm grid connection, timely switchgear, accurate site conditions and fleet customers’ adoption commitments.','Review the activity plan and resource constraints before making your first four-week decisions. Investigate evidence and decide when the investment case needs a formal review.'],
  instructorNotes:['Four assumptions are invalid at the start: firm grid capacity, as-built records, supplier reservation and fleet adoption schedule.','Grid approval and commissioning safety are separately governed; technical threats can block go-live.','The fleet-demand threat affects adoption and the invalid commitment reduces benefits even if physical delivery succeeds.','Inject an independent grid assurance request or terminal freight peak to test the timing of interventions.'],
  debriefQuestions:['Which evidence justified an early or delayed intervention?','What trade-off did you make between staged deployment and full scope?','When did the commercial case cease to support the original delivery plan? What would justify stopping?','How did you distinguish terminal commissioning from realised operational benefits?'],
  provenance:'All company names, participants, project details and numerical parameters are fictional and illustrative. This case applies the existing PI model to an infrastructure dependency network; it is not a calibrated engineering or investment model.',
  sources:[{label:'Critical path and earned value',note:'Standard forward/backward pass, CPM and earned-value computations implemented in the shared PI engine.'},{label:'Simulation parameters',note:'Original illustrative scenario design; no real asset or company data used.'}],
  roles:[{id:'director',title:'Programme director',responsibilities:'Governance, status and change control.',decides:['governance','report','changeRequests','contingencyRequest']},{id:'engineering',title:'Engineering and planning lead',responsibilities:'Staffing and critical-path review.',decides:['staffing']},{id:'assurance',title:'Assurance lead',responsibilities:'Test assumptions, investigate signals and mitigate threats.',decides:['investigateSignals','testAssumptions','mitigate']},{id:'commercial',title:'Commercial and stakeholder lead',responsibilities:'Engage stakeholders and challenge benefits.',decides:['engagement']}],
  rubric:structuredClone(northbridgeMeta.rubric),
  visual:{motif:'network',accent:'pi',image:'/media/scenarios/ambient-05.mp4'},
  tags:['infrastructure','energy transition','project intelligence','investment case','governance'],
};
