import {describe,it,expect} from 'vitest';
import {recordedHarvestKg,recordedStoredKg,recordedExitKg,recordedExitedKg,remainingWeightKg,canExitMeasuredKg,measuredLotsKg,completeWeightSum,recordedNonnegative,recordedRemainingFrigoKg,recordedOtherAllocationsKg} from '@/lib/fresh-fruit-weight';
const lot=(poidsNetKg:string,colis="2")=>({nature:"FICTIVE",poidsNetKg,colis});
describe('Lot 4A — poids nets documentés seulement',()=>{
 it('ancien colis sans poids, poids moyen ou total supposé restent non confirmés',()=>{
  const r={unit:"Caisses",qty:"10",frigoQty:"8",avgCrateWeightKg:"15",totalKg:150};
  const before=JSON.stringify(r);expect(recordedHarvestKg(r)).toBeNull();expect(recordedStoredKg(r)).toBeNull();expect(JSON.stringify(r)).toBe(before);
  expect(recordedHarvestKg({...r,unit:"Caisse/Colis"})).toBeNull();
 });
 it('unité kg et quintal explicites sont converties correctement; inconnue ou conflit refusé',()=>{
  expect(recordedHarvestKg({unit:"Kg",qty:"50",totalKg:50})).toBe(50);
  expect(recordedHarvestKg({unit:"Quintal",qty:"1,5"})).toBe(150);
  expect(recordedStoredKg({unit:"Quintal",frigoQty:"1,5"})).toBe(150);
  expect(recordedHarvestKg({unit:"Autre",qty:"50"})).toBeNull();
  expect(recordedHarvestKg({unit:"Quintal",qty:"1,5",totalKg:1.5})).toBeNull();
 });
 it('lot net explicite, partiel, zero, négatif, ambigu ou count fractionnaire',()=>{
  expect(measuredLotsKg([lot("13,5"),lot("6.5"),{nature:"",colis:"",poidsNetKg:""}])).toBe(20);
  for(const x of ["","0","-1","10kg","1e3","NaN","Infinity","2 000"])expect(measuredLotsKg([lot(x)])).toBeNull();
  expect(measuredLotsKg([lot("5","1.5")])).toBeNull();
  expect(measuredLotsKg([lot("5","")])).toBe(5);
  expect(measuredLotsKg([lot("5"),lot("")])).toBeNull();
  expect(recordedNonnegative(false)).toBeNull();
 });
 it('V2 summary never replaces missing or discordant raw weighed lots',()=>{
  expect(recordedHarvestKg({schemaVersion:2,totalKg:20,harvestLots:[lot("10"),lot("")]})).toBeNull();
  expect(recordedHarvestKg({schemaVersion:2,totalKg:20,harvestLots:[lot("10"),lot("10")]})).toBe(20);
  expect(recordedHarvestKg({schemaVersion:2,totalKg:20})).toBeNull();
  expect(recordedHarvestKg({schemaVersion:2,totalKg:15,harvestLots:[lot("12")]})).toBeNull();
 });
 it('V2 fridge partial or discordant blocks never authorize outflow',()=>{
  expect(recordedStoredKg({schemaVersion:2,frigoQty:"12",frigoBlocks:[{lots:[lot("12")]}]})).toBe(12);
  expect(recordedStoredKg({schemaVersion:2,frigoQty:"12",frigoBlocks:[{lots:[lot("12"),lot("")]}]})).toBeNull();
  expect(recordedStoredKg({schemaVersion:2,frigoQty:"12",frigoBlocks:[{lots:[lot("11")]}]})).toBeNull();
  expect(recordedStoredKg({schemaVersion:2,frigoQty:"12"})).toBeNull();
  expect(recordedStoredKg({schemaVersion:2,frigoBlocks:[],frigoQty:""})).toBe(0);
 });
 it('historical exit unit unknown invalidates balance; current lines must match qty',()=>{
  expect(recordedExitedKg([{qty:2,mode:"direct"}])).toBeNull();
  expect(recordedExitKg({qty:2,mode:"direct",directLines:[lot("3")]})).toBeNull();
  expect(recordedExitKg({qty:2,mode:"direct",directLines:[lot("2")]})).toBe(2);
  expect(recordedExitKg({qty:2,mode:"mandataire",bordereau:{lines:[lot("2")]}})).toBe(2);
  expect(recordedExitedKg([])).toBe(0);
  expect(remainingWeightKg(12,null)).toBeNull();
 });
 it('no overdraw incl previous 0.5 allowance; zero/negative/rounding guarded',()=>{
  expect(canExitMeasuredKg(12,12)).toBe(true);
  expect(canExitMeasuredKg(12,12.001)).toBe(false);
  expect(canExitMeasuredKg(12,12.49)).toBe(false);
  expect(canExitMeasuredKg(null,1)).toBe(false);
  expect(canExitMeasuredKg(12,null)).toBe(false);
  expect(canExitMeasuredKg(12,0)).toBe(false);
  expect(canExitMeasuredKg(1.004,1.005)).toBe(false);
  expect(remainingWeightKg(10,11)).toBeNull();
  expect(remainingWeightKg(10,9)).toBe(1);
 });
 it('V1 and V2 contradictory 10 harvested / 20 stock cannot authorize exit',()=>{
  expect(recordedRemainingFrigoKg({unit:"Kg",qty:"10",frigoQty:"20"})).toBeNull();
  expect(recordedRemainingFrigoKg({schemaVersion:2,unit:"Kg",qty:"10",harvestLots:[lot("10")],frigoBlocks:[{lots:[lot("20")]}],frigoQty:"20"})).toBeNull();
  expect(recordedRemainingFrigoKg({unit:"Kg",qty:"20",frigoQty:"20"})).toBe(20);
  expect(recordedRemainingFrigoKg({schemaVersion:2,unit:"Kg",harvestLots:[lot("20")],frigoBlocks:[{lots:[lot("20")]}],frigoQty:"20"})).toBe(20);
 });
 it('stock plus allocations cannot exceed harvest; unknown allocation cannot authorize',()=>{
  expect(recordedRemainingFrigoKg({unit:"Kg",qty:"10",frigoQty:"8",directQty:"3"})).toBeNull();
  expect(recordedRemainingFrigoKg({unit:"Kg",qty:"10",frigoQty:"8",directQty:"2"})).toBe(8);
  expect(recordedRemainingFrigoKg({unit:"Kg",qty:"10",frigoQty:"8",destination:"mixte"})).toBeNull();
  const r={schemaVersion:2,unit:"Kg",harvestLots:[lot("10")],frigoBlocks:[{lots:[lot("8")]}],frigoQty:"8"};
  expect(recordedRemainingFrigoKg({...r,directBlocks:[{lines:[lot("3")]}]})).toBeNull();
  expect(recordedRemainingFrigoKg({...r,directBlocks:[{lines:[lot("")]}]})).toBeNull();
  expect(recordedRemainingFrigoKg({...r,directBlocks:[{lines:[lot("2")]}]})).toBe(8);
 });
 it('V1 fridge blocks must agree with any legacy qty and unit',()=>{
  const r={unit:"Kg",qty:"20",frigoQty:"10",frigoBlocks:[{lots:[lot("15")]}]};
  expect(recordedStoredKg(r)).toBeNull();expect(recordedRemainingFrigoKg(r)).toBeNull();
  expect(recordedStoredKg({...r,frigoQty:"15"})).toBe(15);
  expect(recordedStoredKg({...r,unit:"Caisses",frigoQty:"1"})).toBeNull();
  expect(recordedStoredKg({...r,unit:"Quintal",frigoQty:"0,15"})).toBe(15);
 });
 it('V2 old direct summary must have explicit unit Kg and match every measured allocation',()=>{
  const r={schemaVersion:2,unit:"Kg",harvestLots:[lot("10")],frigoBlocks:[{lots:[lot("10")]}],frigoQty:"10"};
  expect(recordedRemainingFrigoKg({...r,directQty:"9",directBlocks:[{lines:[]}]})).toBeNull();
  expect(recordedOtherAllocationsKg({...r,directQty:"9",directBlocks:[{lines:[lot("1")]}]})).toBeNull();
  expect(recordedOtherAllocationsKg({...r,directQty:"abc",directBlocks:[{lines:[]}]})).toBeNull();
  expect(recordedOtherAllocationsKg({...r,directQty:"0",directBlocks:[{lines:[lot("1")]}]})).toBeNull();
  expect(recordedOtherAllocationsKg({...r,directQty:"9",directBlocks:[{lines:[lot("9")]}]})).toBe(9);
  expect(recordedOtherAllocationsKg({...r,unit:"Caisses",directQty:"9",directBlocks:[{lines:[lot("9")]}]})).toBeNull();
  expect(recordedOtherAllocationsKg({...r,unit:"Quintal",directQty:"9",directBlocks:[{lines:[lot("9")]}]})).toBeNull();
  expect(recordedRemainingFrigoKg({...r,frigoQty:"1",frigoBlocks:[{lots:[lot("1")]}],directQty:"9",directBlocks:[{lines:[lot("9")]}]})).toBe(1);
 });
 it('V2 mandataire summary has same strict verification and no masking by matching direct',()=>{
  const r={schemaVersion:2,unit:"Kg",harvestLots:[lot("10")],frigoBlocks:[{lots:[lot("1")]}],frigoQty:"1"};
  expect(recordedOtherAllocationsKg({...r,mandataireQty:"9",bordereaux:[{lines:[]}]})).toBeNull();
  expect(recordedOtherAllocationsKg({...r,mandataireQty:"abc",bordereaux:[{lines:[lot("9")]}]})).toBeNull();
  expect(recordedOtherAllocationsKg({...r,mandataireQty:"8",bordereaux:[{lines:[lot("7")]}],directQty:"2",directBlocks:[{lines:[lot("2")]}]})).toBeNull();
  expect(recordedRemainingFrigoKg({...r,mandataireQty:"7",bordereaux:[{lines:[lot("7")]}],directQty:"2",directBlocks:[{lines:[lot("2")]}]})).toBe(1);
 });
 it('campaign incomplete not displayed as zero or partial total',()=>{
  expect(completeWeightSum([20,null,10])).toBeNull();
  expect(completeWeightSum([20,10])).toBe(30);
  expect(completeWeightSum([])).toBe(0);
 });
});
