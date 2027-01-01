#!/usr/bin/env python3
"""Fail-closed check of AAPT2's decoded AndroidManifest.xml, not source XML."""
import re
import sys

URI = "http://schemas.android.com/apk/res/android"
IDS = {"allowBackup": "0x01010280", "usesCleartextTraffic": "0x010104ec"}

def verify(tree):
    if not tree.strip() or "android.permission.INTERNET" in tree:
        raise ValueError("manifest illisible ou déclaration INTERNET")
    stack = []
    manifest_count = application_count = 0
    seen = {name: [] for name in IDS}
    android_prefix = False
    for line in tree.splitlines():
        if not line.strip():
            continue
        if "\t" in line:
            raise ValueError("indentation AAPT2 inconnue")
        indent = len(line) - len(line.lstrip(" "))
        body = line.strip()
        if body.startswith("N: "):
            if re.fullmatch(r"N: android=" + re.escape(URI) + r"(?: \(line=\d+\))?", body):
                android_prefix = True
            elif body.startswith("N: android="):
                raise ValueError("namespace Android ambigu")
            continue
        element = re.fullmatch(r"E: ([^ ]+) \(line=\d+\)", body)
        if element:
            while stack and stack[-1][0] >= indent:
                stack.pop()
            name = element.group(1)
            if not stack:
                if name != "manifest":
                    raise ValueError("racine manifest absente")
                manifest_count += 1
            if name == "application":
                if len(stack) != 1 or stack[-1][1] != "manifest":
                    raise ValueError("application hors racine")
                application_count += 1
            stack.append((indent, name))
            continue
        if body.startswith("A: "):
            if not stack or indent <= stack[-1][0]:
                raise ValueError("attribut AAPT2 hors élément")
            if stack[-1][1] != "application":
                continue
            # Only direct application attributes, exact Android namespace and resource id.
            for attr, resid in IDS.items():
                if re.match(r"A: (?:[^=]*:)?"+attr+r"\b", body):
                    namespaces = re.escape(URI) + (r"|android" if android_prefix else "")
                    pattern = (
                        r"A: (?:" + namespaces + r"):" + attr + r"\(" + resid +
                        r"\)=(?:false|\(type 0x12\)0x0{1,8})(?: \(Raw: \"false\"\))?"
                    )
                    seen[attr].append(bool(re.fullmatch(pattern, body)))
            continue
        if body.startswith("T: "):
            continue
        raise ValueError("format AAPT2 inconnu")
    if manifest_count != 1 or application_count != 1:
        raise ValueError("manifest/application manquant ou ambigu")
    for attr, values in seen.items():
        if values != [True]:
            raise ValueError(attr + "=false non confirmé (absence, doublon, vrai ou format inconnu)")
    return tuple(IDS)

if __name__ == "__main__":
    try:
        for name in verify(sys.stdin.read()):
            print("PASS: application android:" + name + "=false")
    except ValueError as error:
        raise SystemExit("Refus APK TEST : " + str(error))
