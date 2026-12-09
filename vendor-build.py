#!/usr/bin/env python3
"""Copy only the transitive source dependency set used by V3. No old recognizer."""
import pathlib, re, shutil, sys
src=pathlib.Path(sys.argv[1]).resolve()
dst=pathlib.Path(sys.argv[2]).resolve()
roots=[
"web/map-browser-preview/static-scene.mjs",
"web/map-browser-preview/rom-map-catalog.mjs",
"web/map-browser-preview/rom-floor-candidates.mjs",
"web/map-browser-preview/native-type4-camera.mjs",
"web/map-browser-preview/read-rom-camera-yaw-candidates.mjs",
"web/map-browser-preview/rom-camera-input-gate.mjs",
"web/map-position.mjs",
"web/font-core.mjs",
"web/map-name-match.mjs",
"web/map-name-roi.mjs",
"web/party-marker-calibration.mjs",
"web/map-marker-coordinate.mjs",
"web/ds-screen-detect.mjs",
"web/monster-assets.mjs",
"web/monster-geometry.mjs",
"web/monster-animation.mjs",
"web/monster-cpu-template.mjs",
"web/monster-source-scale.mjs",
"web/encounter-distribution.mjs",
"web/monster-creation-resources.mjs",
"web/monster-field-animation-state.mjs",
]
seen=set()
pattern=re.compile(r"""(?:\bfrom\s*|\bimport\s*)['"](\.[^'"]+)['"]""")
def copy(path):
    p=(src/path).resolve()
    rel=p.relative_to(src)
    if rel in seen:return
    if rel.parts[0]!='web' or p.suffix not in ('.js','.mjs'):
        raise ValueError(f"Unexpected dependency {rel}")
    if re.search(r'(recogniz|recognition|dinov2|yolo|residual|classification|video-tracking)',p.name,re.I):
        raise ValueError(f"Old recognition dependency is forbidden: {rel}")
    data=p.read_text(encoding='utf-8')
    target=dst/rel
    target.parent.mkdir(parents=True,exist_ok=True)
    shutil.copyfile(p,target)
    seen.add(rel)
    for match in pattern.finditer(data):
        dep=match.group(1).split('?')[0]
        copy((p.parent/dep).resolve().relative_to(src))
for p in roots:copy(pathlib.Path(p))
for p in [src/'LICENSE', *list((src/'web/licenses').glob('*')), *list((src/'web/map-browser-preview').glob('LICENSE*')), *list((src/'web/map-browser-preview').glob('*NOTICE*'))]:
    if p.is_file():
        t=dst/p.relative_to(src);t.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(p,t)
for p in sorted(seen):print(p)
print(f"Imported {len(seen)} source modules")
