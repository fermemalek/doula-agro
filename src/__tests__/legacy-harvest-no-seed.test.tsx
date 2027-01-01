// @vitest-environment jsdom
import React from 'react';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {cleanup,render,screen} from '@testing-library/react';
const h=vi.hoisted(()=>({rows:[] as any[],add:vi.fn(),update:vi.fn(),remove:vi.fn(),lang:'fr'}));
vi.mock('@/lib/display-role',()=>({useDisplayRole:()=> 'admin'}));
vi.mock('@/lib/modules-store',()=>({useModuleRecords:(id:string)=>id==="pommier1"?h.rows:[],
 useAllModuleRecords:(mod:string)=>mod==='recolte'?h.rows:[],useModuleActions:()=>({add:h.add,update:h.update,remove:h.remove})}));
vi.mock('@/lib/parcel-store',()=>({useParcels:()=>[]}));
vi.mock('@/lib/i18n',()=>({useTranslation:()=>({lang:h.lang})}));
vi.mock('@/lib/suppliers-store',()=>({useSuppliers:()=>[]}));
vi.mock('@/lib/products-store',()=>({useProducts:()=>[]}));
vi.mock('@/components/rendement/ChambreFroideNegoceSection',()=>({ChambreFroideNegoceSection:()=>null}));
vi.mock('sonner',()=>({toast:{error:vi.fn(),success:vi.fn()}}));
// A runtime seed import itself is forbidden in these entry points.
vi.mock('@/lib/recolte-seed',()=>{throw Error('Forbidden historical runtime import')});
import{RecolteFruitsFrais}from '@/components/modules/RecolteFruitsFrais';
import Rendement from '@/pages/Rendement';
beforeEach(()=>{h.rows=[];h.add.mockReset();h.update.mockReset();h.remove.mockReset();localStorage.clear()});afterEach(()=>{cleanup();vi.restoreAllMocks()});
describe("Lot 5 récolte / rendement lecture seule sur mount",()=>{
 it("montage Pommier 1/2 et Rendement avec cache neuf n'ajoute aucun bordereau ni flag",()=>{
  const spy=vi.spyOn(Storage.prototype,'setItem');const r=render(<RecolteFruitsFrais parcelId="pommier1" canEdit/>);r.rerender(<RecolteFruitsFrais parcelId="pommier2" canEdit/>);r.unmount();
  render(<Rendement/>);expect(h.add).not.toHaveBeenCalled();expect(h.update).not.toHaveBeenCalled();expect(h.remove).not.toHaveBeenCalled();expect(spy).not.toHaveBeenCalled();
 });
 it("existing fictive record remains visible shared Pommier 2 and no write on consultation",()=>{
  const date=new Date().toISOString().slice(0,10);h.rows=[{id:"qa-retained",parcelId:"pommier1",createdAt:1,date,selectedParcelIds:["pommier1","pommier2"],schemaVersion:2,unit:"Kg",qty:"10",totalKg:10,harvestLots:[{id:"l",nature:"FICTIVE",colis:"1",poidsNetKg:"10"}],frigoBlocks:[],frigoExits:[],mainOeuvre:"",transport:"",autres:"",notes:"FICTIVE retained"}];
  const raw=JSON.stringify(h.rows);const spy=vi.spyOn(Storage.prototype,'setItem');render(<RecolteFruitsFrais parcelId="pommier2" canEdit/>);
  expect(screen.getByText("FICTIVE retained")).toBeDefined();expect(JSON.stringify(h.rows)).toBe(raw);expect(h.add).not.toHaveBeenCalled();expect(h.update).not.toHaveBeenCalled();expect(h.remove).not.toHaveBeenCalled();expect(spy).not.toHaveBeenCalled();
 });
});
