// @vitest-environment jsdom
import React from 'react';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {cleanup,render,screen,within} from '@testing-library/react';
const h=vi.hoisted(()=>({records:[] as any[],lang:'fr',add:vi.fn()}));
vi.mock('@/lib/display-role',()=>({useDisplayRole:()=> 'admin'}));
vi.mock('@/lib/modules-store',()=>({useAllModuleRecords:(m:string)=>m==='recolte'?h.records:[],useModuleActions:()=>({add:h.add})}));
vi.mock('@/lib/parcel-store',()=>({useParcels:()=>[{id:'p7',name:'FICTIVE',type:'pommier',info:{surface:'2',nbArbres:'10'}}]}));
vi.mock('@/lib/suppliers-store',()=>({useSuppliers:()=>[]}));
vi.mock('@/lib/products-store',()=>({useProducts:()=>[]}));
vi.mock('@/lib/i18n',()=>({useTranslation:()=>({lang:h.lang})}));
vi.mock('@/lib/recolte-seed',()=>({seedBordereau36387IfNeeded:vi.fn(),seedBordereau002_2026IfNeeded:vi.fn(),seedBordereau2026_03IfNeeded:vi.fn(),seedBordereau001_2026IfNeeded:vi.fn()}));
vi.mock('@/components/rendement/ChambreFroideNegoceSection',()=>({ChambreFroideNegoceSection:()=>null}));
vi.mock('sonner',()=>({toast:{error:vi.fn(),success:vi.fn()}}));
import RendementPage from '@/pages/Rendement';
const old={id:'x',parcelId:'p7',date:'2026-06-01',unit:'Caisses',qty:'10',frigoQty:'10',destination:'frigo',totalVente:500,totalCharges:100,commissionAmount:0};
const pommier=()=>screen.getByRole('heading',{name:/Pommiers/}).closest('div.rounded-2xl') as HTMLElement;
beforeEach(()=>{h.records=[];h.lang='fr';h.add.mockReset();localStorage.clear()});afterEach(cleanup);
describe('Rendement 4B — mêmes preuves poids que récolte',()=>{
 it('legacy caisses sans preuve : production, frigo, rendement et résultat incomplets',()=>{
  h.records=[{...old}];const snapshot=JSON.stringify(h.records);render(<RendementPage/>);
  expect(screen.getAllByText(/Poids incomplet/).length).toBeGreaterThan(2);
  expect(screen.queryByText(/150[,.]0? kg/i)).toBeNull();
  const block=pommier();expect(within(block).getByText(/Net : Incomplet/)).toBeDefined();expect(within(block).getByText('Non calculable')).toBeDefined();
  expect(within(block).queryByText(/t\/ha.*kg\/arbre/)).toBeNull();
  expect(h.add).not.toHaveBeenCalled();expect(JSON.stringify(h.records)).toBe(snapshot);
 });
 it('V2 poids explicite cohérent et stock valide donnent rendement sans modifier les prix historiques',()=>{
  h.records=[{...old,schemaVersion:2,unit:'Kg',qty:'20',totalKg:20,harvestLots:[{id:'l',nature:'FICTIVE',colis:'2',poidsNetKg:'20'}],frigoQty:'20',frigoBlocks:[{id:'f',frigoName:'FICTIVE',chambreNo:'1',entryDate:old.date,tarifType:'fixed',tarifValue:'10',lots:[{id:'l2',nature:'FICTIVE',colis:'2',poidsNetKg:'20'}]}]}];render(<RendementPage/>);
  const block=pommier();expect(within(block).getByText(/20[,.]0 kg \(2 colis\)/)).toBeDefined();
  expect(within(block).getByText(/t\/ha.*kg\/arbre/)).toBeDefined();expect(within(block).getByText('Non calculable')).toBeDefined(); // exact 2A no-record cost qualification is still restrictive
 });
 it('contradiction récolte10 / stock20 masque résultat et stock, rendement mesuré propre reste connu',()=>{
  h.records=[{...old,unit:'Kg',qty:'10',totalKg:10,frigoQty:'20'}];render(<RendementPage/>);
  const block=pommier();expect(within(block).getByText(/Net : Incomplet/)).toBeDefined();expect(within(block).getByText('Non calculable')).toBeDefined();
  expect(screen.getByText(/Frigo: Poids incomplet/)).toBeDefined();expect(screen.queryByText(/Frigo: 20 kg/)).toBeNull();
 });
 it('V2 direct summary9 with empty measured lines masks fridge stock even if harvest10 and stock10',()=>{
  h.records=[{...old,schemaVersion:2,unit:'Kg',qty:'10',totalKg:10,harvestLots:[{id:'l',nature:'FICTIVE',colis:'2',poidsNetKg:'10'}],frigoQty:'10',frigoBlocks:[{id:'f',frigoName:'FICTIVE',chambreNo:'1',entryDate:old.date,tarifType:'fixed',tarifValue:'',lots:[{id:'l2',nature:'FICTIVE',colis:'2',poidsNetKg:'10'}]}],directQty:'9',directBlocks:[{id:'d',clientName:'FICTIVE',paymentStatus:'paye',lines:[]}]}];render(<RendementPage/>);
  expect(screen.getByText(/Frigo: Poids incomplet/)).toBeDefined();expect(within(pommier()).getByText(/Net : Incomplet/)).toBeDefined();
 });
 it('arabe : poids incomplet, pas de 150kg estimés',()=>{
  h.lang='ar';h.records=[{...old}];render(<RendementPage/>);expect(screen.getAllByText(/وزن غير مكتمل/).length).toBeGreaterThan(1);expect(screen.queryByText(/150[,.]0? kg/i)).toBeNull();
 });
});
