import { describe, expect, it } from 'vitest';
import { declaredPlanDimension, explicitMeasurement, mergeCloudPollinator, recordedPositions } from '@/lib/parcel-plan-safety';
describe('branche historique : données de parcelles et plan non inventées',()=>{
 it('n’utilise pas 10×20 ou le total d’arbres quand dimensions absentes ou composites',()=>{
  for(const value of ['', '141/766', '39/48', '1,6','0','201','NaN',undefined]) expect(declaredPlanDimension(value)).toBeNull();
  expect(declaredPlanDimension(' 39 ')).toBe(39);expect(declaredPlanDimension('48')).toBe(48);
 });
 it('préserve les positions enregistrées même hors d’une nouvelle grille',()=>{
  expect(recordedPositions({L5P25:{x:1},L999P1:{x:2},bad:{x:3}}).map(({l,p})=>[l,p])).toEqual([[5,25],[999,1]]);
 });
 it('préserve variété locale confirmée et ne l’invente pas',()=>{
  expect(mergeCloudPollinator(true,'G')).toBe('G');expect(mergeCloudPollinator(true,'S')).toBe('S');expect(mergeCloudPollinator(true,'')).toBe('P');expect(mergeCloudPollinator(false,'G')).toBe('G'); // legacy conflict unresolved, preserve local detail
 });
 it('parse virgule uniquement pour mesure explicite, pas ancienne conversion',()=>{
  expect(explicitMeasurement('12,5')).toBe(12.5);expect(explicitMeasurement('12.5')).toBe(12.5);expect(explicitMeasurement('')).toBeNull();for(const v of ['12,5,3','0','abc','-2']) expect(explicitMeasurement(v)).toBeUndefined();
 });
});
