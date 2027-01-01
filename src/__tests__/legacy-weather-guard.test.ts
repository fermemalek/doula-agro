import {describe,it,expect,vi,afterEach} from "vitest";
import {diagnoseWindForDate,evaluateWeatherFreshness} from "@/lib/weather-forecast";
import {captureWeatherSnapshot} from "@/lib/weather-snapshot";
afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers()});
describe("legacy weather safeguards, fixtures only",()=>{
 it("preserves calm but rejects unknown/invalid wind, outside coverage and unsafe wind",async()=>{
  const day="2027-02-01",dt=Date.parse(day+"T10:00:00Z")/1000;
  let list:any[]=[{dt,wind:{speed:0}}];vi.stubGlobal("fetch",vi.fn(async()=>({ok:true,json:async()=>({list})})));
  expect((await diagnoseWindForDate(day))?.windKmh).toBe(0);
  list=[{dt,wind:{}}];expect(await diagnoseWindForDate(day)).toBeNull();
  list=[{dt,wind:{speed:-1}}];expect(await diagnoseWindForDate(day)).toBeNull();
  list=[{dt,wind:{speed:6}}];expect((await diagnoseWindForDate(day))?.ok).toBe(false);
  expect(await diagnoseWindForDate("2027-02-07")).toBeNull();expect(await diagnoseWindForDate("2027-02-31")).toBeNull();
 });
 it("does not treat future timestamps or rounded-overdue observations as fresh",()=>{
  const now=Date.parse("2030-01-01T00:00:00Z");expect(evaluateWeatherFreshness(new Date(now+1).toISOString(),now).status).toBe("unknown");
  expect(evaluateWeatherFreshness(new Date(now-180*60000-1).toISOString(),now).status).toBe("stale");
  expect(evaluateWeatherFreshness(new Date(now-180*60000).toISOString(),now).status).toBe("fresh");
 });
 it("stores observation time separately and refuses absent/future observation",async()=>{
  vi.useFakeTimers();vi.setSystemTime(new Date("2030-01-01T00:00:00Z"));let data:any={dt:1893452400,main:{temp:0,humidity:0},wind:{speed:0}};
  vi.stubGlobal("fetch",vi.fn(async()=>({ok:true,json:async()=>data})));
  const record=await captureWeatherSnapshot();expect(record.observed_at).toBe(new Date(data.dt*1000).toISOString());expect(record.temp_c).toBe(0);expect(record.wind_ms).toBe(0);
  data={dt:1893459600,main:{temp:12}};expect((await captureWeatherSnapshot()).temp_c).toBeNull();
  data={main:{temp:12}};const unknown=await captureWeatherSnapshot();expect(unknown.observed_at).toBeNull();expect(unknown.temp_c).toBeNull();
 });
});
