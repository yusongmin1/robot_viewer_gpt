"""Update the bundled Go2 example from the user's flip project."""
import json
from pathlib import Path
import sys
from zipfile import ZipFile, ZIP_DEFLATED
import numpy as np

source = Path(sys.argv[1]).resolve()
out = Path(__file__).parent
with ZipFile(out / 'go2.zip', 'w', ZIP_DEFLATED, compresslevel=8) as archive:
    for filename in ['go2.xml', 'scene.xml', *sorted((source / 'model' / 'assets').glob('*.obj'))]:
        asset = source / 'model' / filename
        archive.write(asset, asset.relative_to(source / 'model'))
tracks = {}
for name in ['front', 'back']:
    with np.load(source / 'data' / (name+'_opt.npz')) as data:
        tracks[name] = dict(t=data['t'].round(5).tolist(), q=data['q'].round(9).tolist())
(out / 'tracks.json').write_text(json.dumps(tracks, separators=(',',':')))
