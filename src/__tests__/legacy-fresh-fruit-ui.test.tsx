// @vitest-environment jsdom
import React from 'react';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen} from '@testing-library/react';
import type {FreshFruitHarvestRecord} from '@/components/modules/RecolteFruitsFrais';
const h=vi.hoisted(()=>({records:[] as any[],add:vi.fn(),update:vi.fn(),remove:vi.fn(),error:vi.fn(),success:vi.fn(),lang:'fr'}));
vi.mock('@/lib/modules-store',()=>({useModuleRecords:(id:string)=>id==='FICTIVE'?h.records:[],useModuleActions:()=>({add:h.add,update:h.update,remove:h.remove})}));
vi.mock('@/lib/parcel-store',()=>({useParcels:()=>[]}));
vi.mock('@/lib/i18n',()=>({useTranslation:()=>({lang:h.lang})}));
vi.mock('@/lib/recolte-seed',()=>({seedBordereau36387IfNeeded:vi.fn(),seedBordereau002_2026IfNeeded:vi.fn(),seedBordereau2026_03IfNeeded:vi.fn(),seedBordereau001_2026IfNeeded:vi.fn()}));
vi.mock('sonner',()=>({toast:{error:h.error,success:h.success}}));
import {RecolteFruitsFrais} from '@/components/modules/RecolteFruitsFrais';
const today=new Date().toISOString().slice(0,10);
const base={id:'fictive-record',createdAt:1,date:today,unit:'Caisses',qty:'10',price:'0',frigoQty:'10',destination:'frigo',notes:'FICTIVE',mainOeuvre:'',transport:'',autres:''} as FreshFruitHarvestRecord;
const mount=(showForm=false,onOpenForm=vi.fn())=>render(<RecolteFruitsFrais parcelId="FICTIVE" canEdit showForm={showForm} onOpenForm={onOpenForm}/>);
beforeEach(()=>{h.records=[];h.lang='fr';h.add.mockReset();h.update.mockReset();h.remove.mockReset();h.error.mockReset();h.success.mockReset();localStorage.clear()});afterEach(cleanup);
describe('Récolte UI legacy : aucun poids inventé et aucune sortie dangereuse',()=>{
 it('legacy crate unknown shows incomplete, no 150 kg and no outbound or auto-conversion',()=>{
  h.records=[{...base}];const raw=JSON.stringify(h.records);
  mount();expect(screen.getAllByText(/Poids incomplet/).length).toBeGreaterThan(0);
  expect(screen.queryByText(/150[,.]0? kg/i)).toBeNull();expect(screen.queryByRole('button',{name:'Enregistrer une sortie du frigo'})).toBeNull();
  expect((screen.getByTitle('Rapprochement historique requis') as HTMLButtonElement).disabled).toBe(true);
  expect(h.update).not.toHaveBeenCalled();expect(h.add).not.toHaveBeenCalled();expect(JSON.stringify(h.records)).toBe(raw);
 });
 it('legacy Arabic view does not display inferred 150 kg or outbound',()=>{
  h.lang='ar';h.records=[{...base}];mount();expect(screen.getAllByText(/وزن غير مكتمل/).length).toBeGreaterThan(0);
  expect(screen.queryByRole('button',{name:'تسجيل خروج من غرفة التبريد'})).toBeNull();expect(h.update).not.toHaveBeenCalled();
 });
 it('V2 partial measured lot is correctable explicitly with no automatic write',()=>{
  h.records=[{...base,schemaVersion:2,unit:'Kg',qty:'0',totalKg:0,harvestLots:[{id:'l1',nature:'FICTIVE',colis:'2',poidsNetKg:''}],frigoBlocks:[{id:'f1',frigoName:'FICTIVE',chambreNo:'1',entryDate:today,tarifType:'fixed',tarifValue:'',lots:[{id:'l2',nature:'FICTIVE',colis:'2',poidsNetKg:''}]}],frigoQty:''}];
  const open=vi.fn();mount(false,open);const edit=screen.getByTitle('Modifier') as HTMLButtonElement;expect(edit.disabled).toBe(false);fireEvent.click(edit);expect(open).toHaveBeenCalledTimes(1);
  expect(h.update).not.toHaveBeenCalled();expect(h.add).not.toHaveBeenCalled();expect(screen.queryByRole('button',{name:'Enregistrer une sortie du frigo'})).toBeNull();
 });
 it('legacy kg stock explicit remains usable; outbound modal starts blank, not stock as shipment',()=>{
  h.records=[{...base,unit:'Kg',qty:'10',totalKg:10,frigoQty:'10'}];mount();fireEvent.click(screen.getByRole('button',{name:'Enregistrer une sortie du frigo'}));expect(h.update).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button',{name:'Vente directe'}));
  const kg=screen.getByPlaceholderText('Kg') as HTMLInputElement;expect(kg.value).toBe('');
  fireEvent.change(kg,{target:{value:'10.2'}});fireEvent.click(screen.getByRole('button',{name:'Valider la sortie'}));expect(h.update).not.toHaveBeenCalled();expect(h.error).toHaveBeenCalled();
  fireEvent.change(kg,{target:{value:'10'}});fireEvent.change(screen.getByPlaceholderText('DA/kg'),{target:{value:'2'}});
  fireEvent.click(screen.getByRole('button',{name:'Valider la sortie'}));expect(h.update).toHaveBeenCalledTimes(1);
  expect(h.update.mock.calls[0][0]).toBe('FICTIVE');expect(h.update.mock.calls[0][3].frigoExits[0]).toMatchObject({qty:10,mode:'direct'});
 });
 it('explicit V2 correction fills only typed measured weights before saving',()=>{
  h.records=[{...base,schemaVersion:2,unit:'Kg',qty:'0',totalKg:0,harvestLots:[{id:'l1',nature:'FICTIVE',colis:'2',poidsNetKg:''}],frigoBlocks:[{id:'f1',frigoName:'FICTIVE',chambreNo:'1',entryDate:today,tarifType:'fixed',tarifValue:'',lots:[{id:'l2',nature:'FICTIVE',colis:'2',poidsNetKg:''}]}],frigoQty:''}];
  const App=()=>{const [open,setOpen]=React.useState(false);return <RecolteFruitsFrais parcelId="FICTIVE" canEdit showForm={open} onOpenForm={()=>setOpen(true)}/>};
  render(<App/>);fireEvent.click(screen.getByTitle('Modifier'));expect(h.update).not.toHaveBeenCalled();
  const save=screen.getByRole('button',{name:/Mettre à jour|Actualiser|Modifier la récolte/i}) as HTMLButtonElement;
  expect(save.disabled).toBe(true);
  fireEvent.change(screen.getByPlaceholderText('0.0'),{target:{value:'10'}});
  fireEvent.change(screen.getByPlaceholderText('Kg'),{target:{value:'10'}});
  expect(save.disabled).toBe(false);fireEvent.click(save);expect(h.update).toHaveBeenCalledTimes(1);
  expect(h.update.mock.calls[0][3]).toMatchObject({totalKg:10,frigoQty:'10',harvestLots:[{poidsNetKg:'10'}]});
  expect(h.add).not.toHaveBeenCalled();
 });
 it('V1 harvest 10 / stock20 blocks exit and retains history',()=>{
  h.records=[{...base,unit:'Kg',qty:'10',totalKg:10,frigoQty:'20'}];mount();
  expect(screen.queryByRole('button',{name:'Enregistrer une sortie du frigo'})).toBeNull();expect(screen.getByText(/Sortie bloquée/)).toBeDefined();expect(h.update).not.toHaveBeenCalled();
 });
 it('V2 harvest10 / stored8 + direct3 contradiction blocks outbound',()=>{
  h.records=[{...base,schemaVersion:2,unit:'Kg',qty:'10',totalKg:10,harvestLots:[{id:'l1',nature:'FICTIVE',poidsNetKg:'10',colis:'2'}],frigoBlocks:[{id:'f1',frigoName:'FICTIVE',chambreNo:'1',entryDate:today,tarifType:'fixed',tarifValue:'',lots:[{id:'l2',nature:'FICTIVE',poidsNetKg:'8',colis:'2'}]}],frigoQty:'8',directBlocks:[{id:'d1',clientName:'FICTIVE',paymentStatus:'paye',lines:[{id:'l3',nature:'FICTIVE',poidsNetKg:'3',colis:'1',prixUnitaire:'1'}]}]}];
  mount();expect(screen.queryByRole('button',{name:'Enregistrer une sortie du frigo'})).toBeNull();expect(screen.getByText(/Sortie bloquée/)).toBeDefined();expect(h.update).not.toHaveBeenCalled();
 });
 it('V2 old summary 9 with empty direct lines forbids stock exit and destructive history edit',()=>{
  h.records=[{...base,schemaVersion:2,unit:'Kg',qty:'10',totalKg:10,harvestLots:[{id:'l1',nature:'FICTIVE',poidsNetKg:'10',colis:'2'}],frigoBlocks:[{id:'f1',frigoName:'FICTIVE',chambreNo:'1',entryDate:today,tarifType:'fixed',tarifValue:'',lots:[{id:'l2',nature:'FICTIVE',poidsNetKg:'10',colis:'2'}]}],frigoQty:'10',directQty:'9',directBlocks:[{id:'d1',clientName:'FICTIVE',paymentStatus:'paye',lines:[]}]}];
  const raw=JSON.stringify(h.records);mount();expect(screen.queryByRole('button',{name:'Enregistrer une sortie du frigo'})).toBeNull();expect((screen.getByTitle('Rapprochement historique requis') as HTMLButtonElement).disabled).toBe(true);expect(h.update).not.toHaveBeenCalled();expect(JSON.stringify(h.records)).toBe(raw);
 });
 it('unknown old exit qty blocks outbound even with explicit legacy kg balance',()=>{
  h.records=[{...base,unit:'Kg',qty:'10',totalKg:10,frigoQty:'10',frigoExits:[{id:'x',date:today,mode:'direct',buyerName:'FICTIVE',qty:2,unitPrice:1,commissionAmount:0,grossAmount:2,netAmount:2,paymentStatus:'paye'}]}];mount();
  expect(screen.getAllByText(/Unité historique non confirmée/).length).toBeGreaterThan(0);expect(screen.queryByRole('button',{name:'Enregistrer une sortie du frigo'})).toBeNull();expect(h.update).not.toHaveBeenCalled();
 });
});
