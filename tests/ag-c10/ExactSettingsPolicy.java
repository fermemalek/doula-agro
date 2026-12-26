package com.doula.agro.testsim.c10;

import java.util.ArrayList;
import java.util.List;
import java.util.Objects;

/** Test-only pure policy: no Android APIs, no permission actions; fail closed. */
public final class ExactSettingsPolicy {
    public static final String SETTINGS = "com.android.settings";
    public static final String PAGE = "Alarms & reminders";
    public static final String ALLOW = "Allow setting alarms and reminders";
    public interface Semantics<T> {
        T parent(T node);
        String pkg(T node);
        boolean checkable(T node);
        boolean clickable(T node);
        boolean enabled(T node);
        boolean checked(T node);
    }
    private static void require(boolean v, String message) {
        if (!v) throw new IllegalStateException(message);
    }
    private static <T> T unique(List<T> group, String message) {
        require(group != null && group.size() == 1, message);
        return group.get(0);
    }
    private static <T> List<T> ancestry(T node, Semantics<T> s, int max) {
        List<T> path = new ArrayList<>();
        T current = node;
        for (int i = 0; i <= max && current != null; i++) {
            require(!path.contains(current), "cyclic accessibility ancestry");
            path.add(current);
            current = s.parent(current);
        }
        return path;
    }
    public static <T> T select(String foreground, boolean exactAllowed,
                               List<T> appLabels, List<T> pageTitles, List<T> permissionLabels,
                               List<T> checkables, Semantics<T> s) {
        require(SETTINGS.equals(foreground), "Settings not foreground");
        require(!exactAllowed, "exact permission already allowed");
        T app = unique(appLabels, "sandbox app label absent or ambiguous");
        T page = unique(pageTitles, "Alarms page title absent or ambiguous");
        T label = unique(permissionLabels, "alarm permission label absent or ambiguous");
        T control = unique(checkables, "checkable Settings control absent or ambiguous");
        for (T x : List.of(app, page, label, control))
            require(SETTINGS.equals(s.pkg(x)), "node outside Settings");
        require(!Objects.equals(app, page) && !Objects.equals(app, label)
                && !Objects.equals(page, label), "labels overlap");
        require(s.checkable(control) && s.clickable(control) && s.enabled(control)
                && !s.checked(control), "control not enabled, clickable, checkable, unchecked");
        List<T> labelPath = ancestry(label, s, 3);
        List<T> appPath = ancestry(app, s, 8);
        List<T> pagePath = ancestry(page, s, 8);
        require(!appPath.contains(control) && !pagePath.contains(control), "control wraps page/app identity");
        // SPA: merged node owns label, or label is a text descendant of the toggle row.
        if (labelPath.contains(control)) return control;
        // Split accessibility: labelled row has a separate checkable child. Only near common
        // ancestor (<=2 edges each); never whole screen, page title, app identity or foreign UI.
        List<T> controlPath = ancestry(control, s, 2);
        for (int i = 1; i < Math.min(3, labelPath.size()); i++) {
            T common = labelPath.get(i);
            if (!SETTINGS.equals(s.pkg(common)) || appPath.contains(common) || pagePath.contains(common)) continue;
            if (controlPath.indexOf(common) >= 1) return control;
        }
        throw new IllegalStateException("checkable control not uniquely tied to permission label");
    }

    // Self-test uses the exact selector policy, not a translation or a live permission mutation.
    static final class N {
        final String name; final N parent; final String pkg; final boolean checkable,clickable,enabled,checked;
        N(String name,N parent,String pkg,boolean c,boolean click,boolean e,boolean on){this.name=name;this.parent=parent;this.pkg=pkg;checkable=c;clickable=click;enabled=e;checked=on;}
    }
    static N plain(String n,N p){return new N(n,p,SETTINGS,false,false,true,false);}
    static N toggle(String n,N p){return new N(n,p,SETTINGS,true,true,true,false);}
    static final Semantics<N> S = new Semantics<>() {
        public N parent(N n){return n.parent;}
        public String pkg(N n){return n.pkg;}
        public boolean checkable(N n){return n.checkable;}
        public boolean clickable(N n){return n.clickable;}
        public boolean enabled(N n){return n.enabled;}
        public boolean checked(N n){return n.checked;}
    };
    static int count;
    static void ok(String name, Runnable test){test.run();count++;System.out.println("PASS "+name);}
    static void rejects(String name,Runnable test){try{test.run();throw new AssertionError("unsafe acceptance "+name);}catch(IllegalStateException expected){count++;System.out.println("PASS refusal "+name);}}
    static void equal(N expected,N got){if(expected!=got)throw new AssertionError("wrong node");}
    public static void main(String[] args){
        N root=plain("root",null), app=plain("test-app",root), page=plain("page",root);
        N merged=toggle("merged",root), child=plain("label",merged);
        N row=plain("pref-row",root), siblingLabel=plain("label",row), siblingToggle=toggle("switch",row);
        N split1=plain("title-wrap",row),split2=plain("switch-wrap",row),nestedTitle=plain("label",split1),nestedToggle=toggle("switch",split2);
        ok("Compose merged",()->equal(merged,select(SETTINGS,false,List.of(app),List.of(page),List.of(merged),List.of(merged),S)));
        ok("label child of toggle",()->equal(merged,select(SETTINGS,false,List.of(app),List.of(page),List.of(child),List.of(merged),S)));
        ok("split labelled sibling",()->equal(siblingToggle,select(SETTINGS,false,List.of(app),List.of(page),List.of(siblingLabel),List.of(siblingToggle),S)));
        ok("split two wrappers",()->equal(nestedToggle,select(SETTINGS,false,List.of(app),List.of(page),List.of(nestedTitle),List.of(nestedToggle),S)));
        rejects("wrong foreground",()->select("other",false,List.of(app),List.of(page),List.of(merged),List.of(merged),S));
        rejects("already granted",()->select(SETTINGS,true,List.of(app),List.of(page),List.of(merged),List.of(merged),S));
        rejects("ambiguous app",()->select(SETTINGS,false,List.of(app,plain("other",root)),List.of(page),List.of(merged),List.of(merged),S));
        rejects("missing page",()->select(SETTINGS,false,List.of(app),List.of(),List.of(merged),List.of(merged),S));
        rejects("duplicate permission label",()->select(SETTINGS,false,List.of(app),List.of(page),List.of(merged,child),List.of(merged),S));
        rejects("two controls",()->select(SETTINGS,false,List.of(app),List.of(page),List.of(merged),List.of(merged,siblingToggle),S));
        rejects("no controls",()->select(SETTINGS,false,List.of(app),List.of(page),List.of(merged),List.of(),S));
        rejects("unrelated root sibling",()->select(SETTINGS,false,List.of(app),List.of(page),List.of(child),List.of(siblingToggle),S));
        N foreign=new N("switch",row,"foreign",true,true,true,false);
        rejects("foreign node",()->select(SETTINGS,false,List.of(app),List.of(page),List.of(siblingLabel),List.of(foreign),S));
        N disabled=new N("disabled",row,SETTINGS,true,true,false,false), checked=new N("checked",row,SETTINGS,true,true,true,true), notClickable=new N("not-clickable",row,SETTINGS,true,false,true,false), nonCheckable=new N("not-checkable",row,SETTINGS,false,true,true,false);
        rejects("disabled",()->select(SETTINGS,false,List.of(app),List.of(page),List.of(siblingLabel),List.of(disabled),S));
        rejects("checked",()->select(SETTINGS,false,List.of(app),List.of(page),List.of(siblingLabel),List.of(checked),S));
        rejects("not clickable",()->select(SETTINGS,false,List.of(app),List.of(page),List.of(siblingLabel),List.of(notClickable),S));
        rejects("not checkable",()->select(SETTINGS,false,List.of(app),List.of(page),List.of(siblingLabel),List.of(nonCheckable),S));
        N whole=toggle("whole-page",null);
        rejects("control contains page identity",()->select(SETTINGS,false,List.of(plain("app",whole)),List.of(plain("page",whole)),List.of(plain("label",whole)),List.of(whole),S));
        System.out.println("TOTAL "+count+"/18");
        if(count!=18)throw new AssertionError("test count");
    }
}
