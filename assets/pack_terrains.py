"""Freeze the six supplied MJCF terrains for the standalone viewer.

Usage: python assets/pack_terrains.py <go2 scene folder> <go2_rl_lab root>
"""
from pathlib import Path
import sys
import json
import xml.etree.ElementTree as ET
from zipfile import ZipFile, ZIP_DEFLATED
import mujoco as mj
import numpy as np

scenes = Path(sys.argv[1]).resolve()
parkour = Path(sys.argv[2]).resolve() / 'deploy/deploy_mujoco/assets/parkour'
paths = [scenes / (k+'.xml') for k in ('cross_slope','cross_stairs','race_track','scene')]
paths += [parkour / (k+'.xml') for k in ('climb','gap')]

def freeze(file, archive):
    root = ET.parse(file).getroot()
    # Only the static world belongs to a preset. The current robot, lighting
    # and camera come from the viewer and must be independent of the source.
    for section in list(root):
        if section.tag not in ('asset','worldbody'):
            root.remove(section)
    textures = {}
    for asset in root.findall('asset/*[@file]'):
        path = file.parent / asset.get('file')
        if not path.exists():
            path = file.parent / 'assets' / asset.get('file')
        asset.set('file',str(path))
        if asset.tag == 'texture':
            textures[asset.get('name')] = path
    materials = {el.get('name'):textures[el.get('texture')] for el in root.findall('asset/material')
                 if el.get('texture') in textures}
    m = mj.MjModel.from_xml_string(ET.tostring(root, encoding='unicode'))
    d = mj.MjData(m)
    mj.mj_forward(m,d)
    out = dict(floor=0, boxes=[], labels=[], fields=[], cylinders=[])
    for i, kind in enumerate(m.geom_type):
        mat = m.mat(int(m.geom_matid[i])).name if m.geom_matid[i] >= 0 else ''
        pos = d.geom_xpos[i].round(9).tolist()
        quat = np.empty(4)
        mj.mju_mat2Quat(quat,d.geom_xmat[i])
        q = quat[[1,2,3,0]].round(10).tolist()
        size = (m.geom_size[i]*2).round(9).tolist()
        color = mat or (m.geom_rgba[i,:3].round(4).tolist() if not np.all(m.geom_rgba[i,:3]==.5) else None)
        if kind == mj.mjtGeom.mjGEOM_PLANE:
            out['floor'] = pos[2]
        elif mat in materials:
            img = materials[mat]
            if img.name not in archive.namelist():
                archive.write(img,img.name)
            out['labels'].append([pos,q,size,img.name])
        elif kind == mj.mjtGeom.mjGEOM_BOX:
            out['boxes'].append([pos,q,size,color])
        elif kind == mj.mjtGeom.mjGEOM_CYLINDER:
            out['cylinders'].append([pos,q,size,color])
        elif kind == mj.mjtGeom.mjGEOM_HFIELD:
            index = m.geom_dataid[i]
            start = m.hfield_adr[index]
            rows,cols = int(m.hfield_nrow[index]), int(m.hfield_ncol[index])
            name = file.stem+'-'+str(index)+'.f32'
            archive.writestr(name,m.hfield_data[start:start+rows*cols].astype('<f4').tobytes())
            out['fields'].append([pos,q,m.hfield_size[index].tolist(),name,rows,cols])
        else:
            raise ValueError(kind)
    if file.stem in ('climb','gap'):
        stride = len(out['boxes'])//10
        levels = []
        for i in range(10):
            base,obstacle = out['boxes'][i*stride:i*stride+2]
            start = base[0][0]-base[2][0]/2+1
            distance = obstacle[2][2] if file.stem=='climb' else obstacle[0][0]-obstacle[2][0]/2-base[0][0]-base[2][0]/2
            levels.append([round(start,5),round(distance*100,2)])
        out['levels'] = levels
    archive.writestr(file.stem+'.json',json.dumps(out,separators=(',',':')))
    print(file.name,len(out['boxes']),'boxes',len(out['labels']),'labels',out.get('levels',''))

with ZipFile(Path(__file__).with_name('terrains.zip'),'w',ZIP_DEFLATED,compresslevel=9) as zipped:
    for file in paths:
        freeze(file,zipped)
