package com.doula.agro.testsim.c10;

import java.time.Instant;
import java.util.regex.Pattern;

/** Test-only exact transport from JS WebView. Never parse a JSON Number/exponent. */
public final class WebViewIntegerWire {
    public static final long MAX_EPOCH = 253402300799999L;
    public static final long MAX_NATIVE_ID = 2147483646L;
    private static final long MAX_SAFE_INTEGER = 9007199254740991L;
    private static final Pattern DECIMAL = Pattern.compile("[1-9][0-9]{0,15}");
    private static final Pattern UTC_MILLIS = Pattern.compile("[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{3}Z");
    private WebViewIntegerWire() {}
    private static void need(boolean v,String m){if(!v)throw new IllegalArgumentException(m);}
    public static String unquoteSimple(String raw){
        need(raw!=null&&raw.length()>=3&&raw.charAt(0)=='"'&&raw.charAt(raw.length()-1)=='"',"JSON quoted string required");
        String s=raw.substring(1,raw.length()-1);
        need(s.indexOf('"')<0&&s.indexOf('\\')<0,"escaped/ambiguous value refused");
        return s;
    }
    public static long decimal(String s,long max){
        need(max>0&&max<=MAX_SAFE_INTEGER,"invalid bound");
        need(s!=null&&DECIMAL.matcher(s).matches(),"canonical positive decimal string required");
        long n=Long.parseLong(s);
        need(n<=max,"integer outside permitted bound");
        return n;
    }
    public static long quotedDecimal(String s,long max){return decimal(unquoteSimple(s),max);}
    public static int id(String s){return Math.toIntExact(quotedDecimal(s,MAX_NATIVE_ID));}
    public static int idText(String s){return Math.toIntExact(decimal(s,MAX_NATIVE_ID));}
    public static long due(String epochWire,String isoWire,long now,long minExclusive,long maxInclusive){
        long millis=quotedDecimal(epochWire,MAX_EPOCH);
        String iso=unquoteSimple(isoWire);
        need(UTC_MILLIS.matcher(iso).matches(),"canonical UTC milliseconds required");
        Instant instant=Instant.parse(iso);
        need(new java.time.format.DateTimeFormatterBuilder().appendInstant(3).toFormatter().format(instant).equals(iso),"noncanonical UTC date");
        need(instant.toEpochMilli()==millis,"JS epoch and independently parsed ISO disagree");
        need(now>0&&now<=MAX_EPOCH&&minExclusive>=0&&maxInclusive>minExclusive,"invalid clock/window");
        long remaining=millis-now;
        need(remaining>minExclusive&&remaining<=maxInclusive,"due outside permitted future window: "+remaining);
        return millis;
    }
    public static String time(String raw){
        String s=unquoteSimple(raw);
        need(s.matches("([01][0-9]|2[0-3]):[0-5][0-9]"),"invalid HH:mm");
        return s;
    }

    static int count;
    static String q(String s){return "\""+s+"\"";}
    static void equal(long expected,long actual){if(expected!=actual)throw new AssertionError(expected+" != "+actual);}
    static void ok(String n,Runnable r){r.run();count++;System.out.println("PASS "+n);}
    static void reject(String n,Runnable r){try{r.run();throw new AssertionError("unsafe acceptance "+n);}catch(IllegalArgumentException|java.time.DateTimeException e){count++;System.out.println("PASS refusal "+n);}}
    public static void main(String[] argv){
        long due=1798274820000L,now=due-162755,extra=due+123;
        String iso=Instant.ofEpochMilli(due).toString().replace("Z",".000Z"),isoExtra=Instant.ofEpochMilli(extra).toString();
        ok("C12 exact logged epoch",()->equal(due,due(q(Long.toString(due)),q(iso),now,30000,180000)));
        ok("millisecond nonzero roundtrip",()->equal(extra,due(q(Long.toString(extra)),q(isoExtra),now,30000,180000)));
        ok("min + 1 ms",()->equal(due,due(q(Long.toString(due)),q(iso),due-30001,30000,180000)));
        ok("upper inclusive",()->equal(due,due(q(Long.toString(due)),q(iso),due-180000,30000,180000)));
        reject("exactly lower bound",()->due(q(Long.toString(due)),q(iso),due-30000,30000,180000));
        reject("upper + 1 ms",()->due(q(Long.toString(due)),q(iso),due-180001,30000,180000));
        reject("past due",()->due(q(Long.toString(due)),q(iso),due+1,30000,180000));
        reject("observed raw scientific notation",()->quotedDecimal("1.79827482e+12",MAX_EPOCH));
        reject("quoted scientific notation",()->quotedDecimal(q("1.79827482e+12"),MAX_EPOCH));
        reject("scientifically rounded integer vs actual ISO",()->due(q(Long.toString(due)),q(isoExtra),now,30000,180000));
        reject("raw decimal JSON number",()->quotedDecimal(Long.toString(due),MAX_EPOCH));
        reject("fraction",()->quotedDecimal(q("1798274820000.1"),MAX_EPOCH));
        reject("leading zero",()->quotedDecimal(q("01798274820000"),MAX_EPOCH));
        reject("whitespace",()->quotedDecimal(q(" 1798274820000"),MAX_EPOCH));
        reject("negative",()->quotedDecimal(q("-1"),MAX_EPOCH));
        reject("zero",()->quotedDecimal(q("0"),MAX_EPOCH));
        reject("max epoch exceeded",()->quotedDecimal(q(Long.toString(MAX_EPOCH+1)),MAX_EPOCH));
        reject("unsafe JS integer",()->quotedDecimal(q("9007199254740992"),MAX_EPOCH));
        reject("escape",()->quotedDecimal("\"\\u0031\"",MAX_EPOCH));
        reject("invalid ISO",()->due(q(Long.toString(due)),q("2026-02-30T00:00:00.000Z"),now,30000,180000));
        reject("normalized 24-hour timestamp",()->due(q("1798329600000"),q("2026-12-26T24:00:00.000Z"),now,30000,180000));
        reject("normalized leap second",()->due(q(Long.toString(due)),q("2026-12-26T23:59:60.000Z"),now,30000,180000));
        ok("native id min/max",()->{equal(1,id(q("1")));equal(MAX_NATIVE_ID,id(q(Long.toString(MAX_NATIVE_ID))));});
        reject("native id overflow",()->id(q("2147483647")));
        reject("native id exponent",()->id(q("1e+9")));
        ok("array ID decimal",()->equal(623937037,idText("623937037")));
        ok("HH:mm",()->{if(!"07:27".equals(time(q("07:27"))))throw new AssertionError();});
        reject("bad time",()->time(q("25:00")));
        System.out.println("TOTAL "+count+"/28");if(count!=28)throw new AssertionError("count");
    }
}
