import {Matrix4,Quaternion,Vector3} from 'three'

// Jacobi rotations of a real, symmetric 3×3 URDF inertia tensor. The columns
// of V are the principal axes in the link's inertial frame, not its link frame.
export function principalInertia([xx,yy,zz,xy,xz,yz]) {
  const a=[[xx,xy,xz],[xy,yy,yz],[xz,yz,zz]]
  const v=[[1,0,0],[0,1,0],[0,0,1]]
  if(!a.flat().every(Number.isFinite))return null
  const eps=Math.max(Math.abs(xx),Math.abs(yy),Math.abs(zz))*1e-14
  for(let sweep=0;sweep<16;sweep++){
    let changed=false
    for(const [p,q] of [[0,1],[0,2],[1,2]]){
      if(Math.abs(a[p][q])<=eps)continue
      const angle=.5*Math.atan2(2*a[p][q],a[q][q]-a[p][p])
      const c=Math.cos(angle),s=Math.sin(angle)
      for(const row of [...a,...v]){
        const x=row[p],y=row[q]
        row[p]=c*x-s*y
        row[q]=s*x+c*y
      }
      for(let j=0;j<3;j++){
        const x=a[p][j],y=a[q][j]
        a[p][j]=c*x-s*y
        a[q][j]=s*x+c*y
      }
      a[p][q]=a[q][p]=0
      changed=true
    }
    if(!changed)break
  }
  const basis=new Matrix4().set(...v[0],0,...v[1],0,...v[2],0,0,0,0,1)
  return {moments:[a[0][0],a[1][1],a[2][2]],rotation:new Quaternion().setFromRotationMatrix(basis).normalize()}
}

// A uniform box with half-sizes a, b, c has Ix = m (b² + c²) / 3.
// Invert the three principal moments, retaining the order of the principal axes.
export function inertiaHalfSize(mass,moments) {
  if(!(mass>0) || !moments?.every(n=>Number.isFinite(n)&&n>0))return null
  const [x,y,z]=moments
  const squared=[y+z-x,z+x-y,x+y-z].map(n=>1.5*n/mass)
  if(!squared.every(n=>n>0 && Number.isFinite(n)))return null
  return new Vector3(...squared.map(Math.sqrt))
}
