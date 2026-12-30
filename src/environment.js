import * as T from 'three'

// Colors are display RGB, matching flip's cool sky, two checker tones and haze.
export const styles = [
  {name:'仿真网格',sky:['#182c41','#34485d','#293949'],ground:['#506171','#566978','#8195a6'],grid:true},
  {name:'暗夜蓝图',sky:['#020919','#10284a','#23538a'],ground:['#0c1c34','#0e223e','#438dde'],grid:true},
  {name:'柔光影棚',sky:['#a1afc3','#edf2f9','#f6f8fa'],ground:['#dde3eb','#e2e8ef','#b7c2cf'],grid:false},
  {name:'日落山谷',sky:['#715181','#ff9a77','#eeac8c'],ground:['#936d75','#99717a','#e89d88'],grid:false}
]
function canvas2d(w,h) {
  const canvas=document.createElement('canvas')
  canvas.width=w;canvas.height=h
  return canvas.getContext('2d')
}
function gradient(ctx,stops,h) {
  const g=ctx.createLinearGradient(0,0,0,h)
  stops.forEach(([p,color])=>g.addColorStop(p,color))
  ctx.fillStyle=g
  ctx.fillRect(0,0,ctx.canvas.width,h)
}
function skyImage(id,preview=true) {
  const w=2048,h=768,ctx=canvas2d(w,h)
  const {sky}=styles[id]
  let seed=104729
  const random=()=>{seed=seed*16807%2147483647;return seed/2147483647}
  gradient(ctx,[[0,sky[0]],[.86,sky[1]],[1,sky[2]]],h)
  if (id===1) {
    for(let j=0;j<1100;j++){
      ctx.fillStyle='rgba(192,227,255,'+(.1+.7*random())+')'
      ctx.beginPath();ctx.arc(w*random(),h*random(),random()*1.7,0,Math.PI*2);ctx.fill()
    }
  }
  if (id===3) {
    gradient(ctx,[[0,'#4c487a'],[.36,'#b76b8e'],[.66,'#ff9d7a'],[.83,'#ffce8e'],[1,'#f9aa81']],h)
    const x=w*.644, y=h*.672
    const glow=ctx.createRadialGradient(x,y,24,x,y,350)
    glow.addColorStop(0,'#fff8be');glow.addColorStop(.32,'#ffca7790');glow.addColorStop(1,'#ff9f6d00')
    ctx.fillStyle=glow;ctx.fillRect(0,0,w,h)
    if (preview) {ctx.fillStyle='#fffad5';ctx.beginPath();ctx.arc(x,y,56,0,Math.PI*2);ctx.fill()}
    for(let i=0;i<125;i++){
      const x=random()*w,y=(.3+random()*.45)*h,r=10+random()*220
      ctx.fillStyle='rgba(255,217,173,'+(.028+random()*.10)+')'
      ctx.beginPath();ctx.ellipse(x,y,r,1+random()*5,-.025,0,Math.PI*2);ctx.fill()
    }
    // Fractal ridgelines in receding layers of atmospheric haze.
    ;['#e98c77','#cb7271','#a25d6c','#784b65','#513d5a'].forEach((color,layer)=>{
      let heights=[0,0]
      for (let j=0;j<11;j++) {
        const next=[]
        for(let i=1;i<heights.length;i++)
          next.push(heights[i-1], (heights[i-1]+heights[i])/2+(random()-.5)*110*Math.pow(.65,j))
        heights=[...next,0]
      }
      ctx.fillStyle=color;ctx.beginPath();ctx.moveTo(0,h)
      for(let i=0;i<=w;i++){
        const base=565+layer*51, rise=135*Math.pow(Math.abs(i/w-.59)*1.75,1.8)
        const ridge=base+heights[i]-rise*(1+layer*.16)+23*Math.sin(i/119+layer)
        ctx.lineTo(i,layer===4?Math.min(h-2,ridge):ridge)
      }
      ctx.lineTo(w,h);ctx.fill()
    })
  }
  return ctx.canvas
}
const skies=styles.map((_,i)=>skyImage(i))

export function thumbnail(canvas,id) {
  const ctx=canvas.getContext('2d'),w=canvas.width=500,h=canvas.height=264
  const line=id===3?188:113
  ctx.drawImage(skies[id],0,100,2048,668,0,0,w,line+1)
  const {ground,sky}=styles[id]
  ctx.fillStyle=ground[0];ctx.fillRect(0,line,w,h-line)
  ctx.save()
  if (id<=1) {
    // Project checkerboard tiles onto the same horizon as the preview sky.
    const project=(x,y)=>[w*.5+x*1000/y,line+430/y]
    ctx.lineWidth=id===1?2.4:1.7;ctx.strokeStyle=ground[2]
    for(let j=45;j>=2;j--) for(let i=-14;i<14;i++){
      const corners=[project(i,j),project(i+1,j),project(i+1,j+1),project(i,j+1)]
      ctx.fillStyle=ground[Math.abs(i+j)%2]
      ctx.beginPath();corners.forEach(([x,y])=>ctx.lineTo(x,y));ctx.closePath();ctx.fill()
      ctx.beginPath();ctx.moveTo(...corners[0])
      if(id===1 || i%2===0)ctx.lineTo(...corners[3])
      ctx.moveTo(...corners[0])
      if(id===1 || j%2===0)ctx.lineTo(...corners[1])
      ctx.stroke()
    }
  } else if (id===3) {
    const g=ctx.createLinearGradient(0,line,0,h)
    g.addColorStop(0,'#ec9678');g.addColorStop(1,'#764b64')
    ctx.fillStyle=g;ctx.fillRect(0,line,w,h-line)
    for(let j=0;j<100;j++){
      const len=5+17*(1+Math.sin(j*123.689))
      ctx.fillStyle='rgba(255,207,141,.47)'
      ctx.fillRect(w*.644-len+12*Math.sin(j*23.13),line+(h-line)*j/100,len*2,1)
    }
  }
  if(id!==3){
    const fog=ctx.createLinearGradient(0,line,0,line+70)
    fog.addColorStop(0,sky[2]);fog.addColorStop(1,sky[2]+'00')
    ctx.fillStyle=fog;ctx.fillRect(0,line,w,72)
  }
  ctx.restore()
}

const vector=hex=>new T.Vector3(...hex.slice(1).match(/../g).map(s=>parseInt(s,16)/255))
const texture=canvas=>{
  const tex=new T.CanvasTexture(canvas)
  tex.minFilter=T.LinearFilter
  tex.generateMipmaps=false
  return tex
}
export function environment(scene) {
  const textures=skies.map((canvas,id)=>texture(id===3?skyImage(3,false):canvas))
  const uniforms={
    skyTex:{value:textures[0]}, custom:{value:false}, cover:{value:new T.Vector2(1,1)},
    grid:{value:true}, styleId:{value:0}, reflection:{value:true},
    toneA:{value:new T.Vector3()},toneB:{value:new T.Vector3()}, lineColor:{value:new T.Vector3()},
    horizon:{value:new T.Vector3()},scale:{value:1},blurShadow:{value:true},originXY:{value:new T.Vector2()},
    groundFade:{value:1},aspect:{value:1}
  }
  const sky=new T.Mesh(new T.SphereGeometry(1,50,32),new T.ShaderMaterial({
    uniforms,depthWrite:false,depthTest:false,side:T.BackSide,
    vertexShader:`
      varying vec3 ray;
      varying vec4 clip;
      void main() {
        ray=position;
        clip=projectionMatrix * modelViewMatrix*vec4(position,1.);
        gl_Position=clip;
        gl_Position.z=gl_Position.w*.9999;
      }`,
    fragmentShader:`
      varying vec3 ray;
      varying vec4 clip;
      uniform sampler2D skyTex;
      uniform bool custom;
      uniform vec2 cover;
      uniform int styleId;
      uniform float aspect;
      void main(){
        vec2 screen=clip.xy/clip.w*.5+.5;
        vec2 uv=vec2(screen.x,clamp(normalize(ray).z*2.68,.001,.999));
        if(custom) uv=(screen-.5)*cover+.5;
        if (styleId==3) {
          float horizon=.5+1.8660254*viewMatrix[2].z/max(.001,viewMatrix[2].y);
          float elev=max(0.,screen.y-horizon);
          float sy=elev*4.15;
          uv.y=clamp(sy<.57?sy:.57+.423*(1.-exp(-2.36*(sy-.57))),.001,.999);
          vec3 c=texture2D(skyTex,uv).rgb;
          float sun=length(vec2((screen.x-.644)*aspect,elev-.079));
          c=mix(c,vec3(1.,.999,.86),1.-smoothstep(.026,.0285,sun));
          gl_FragColor=vec4(c,1.);
        } else gl_FragColor=texture2D(skyTex,uv);
      }`
  }))
  sky.renderOrder=-100
  sky.frustumCulled=false
  scene.add(sky)
  const mat=new T.ShadowMaterial({depthWrite:true})
  mat.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,uniforms)
    shader.vertexShader='varying vec3 vWorld;\n'+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nvWorld=(modelMatrix*vec4(position,1.0)).xyz;')
    shader.fragmentShader=shader.fragmentShader.replace('void main() {',`
      uniform vec3 toneA,toneB,lineColor,horizon;
      uniform vec2 originXY;
      uniform bool grid,custom,reflection,blurShadow;
      uniform int styleId;
      uniform float scale,groundFade,aspect;
      varying vec3 vWorld;
      float gridAt(vec2 p,float width) {
        vec2 deriv=max(fwidth(p),vec2(.00001));
        vec2 d=abs(fract(p-.5)-.5)/deriv;
        vec2 mask=(1.-smoothstep(vec2(.0),vec2(width),d))*(1.-smoothstep(vec2(.12),vec2(.55),deriv));
        return max(mask.x,mask.y);
      }
      void main() {`).split('gl_FragColor =')[0]+`
        vec2 p=vWorld.xy/scale;
        vec3 dir=normalize(cameraPosition-vWorld);
        float dist=length(cameraPosition-vWorld)/scale;
        float fade=1.-smoothstep(3.,22.,dist);
        float band=smoothstep(.002,.050,dir.z);
        float shadow=1.-getShadowMask();
        float ao=blurShadow ? .22*exp(-dot(p-originXY,p-originXY)*3.8) : 0.;
        vec3 color=mix(toneA,toneB,.5);
        float lines=0.;
        if(grid) {
          vec2 q=p*2.0;
          vec2 s=sin(3.141593*q);
          vec2 edge=smoothstep(-fwidth(q)*1.6,fwidth(q)*1.6,s);
          float checker=mix(edge.x,1.-edge.x,edge.y);
          color=mix(color,mix(toneA,toneB,checker),fade);
          lines=gridAt(p,1.45)*.70;
          if(styleId==1) lines+=gridAt(p*4.,1.25)*.27;
          color=mix(color,lineColor,lines*fade);
        }
        if(styleId==2) color+=vec3(.056)*exp(-dist*.25);
        if(styleId==3) {
          color=mix(color,vec3(.97,.62,.45),.86*exp(-dir.z*10.));
          vec3 inView=(viewMatrix*vec4(-dir,0.)).xyz;
          float sx=.5-1.8660254*inView.x/(inView.z*aspect);
          float sparkle=.5+.5*sin(dot(floor(p*vec2(90.,94.)),vec2(5.,11.)));
          color+=vec3(.33,.31,.16)*exp(-abs(sx-.644)*55.-dir.z*8.)*(.5+sparkle);
        }
        color=mix(horizon,color,band);
        color*=1.-shadow*.43-ao*(1.-shadow*.55);
        float alpha=reflection ? .930 : 1.;
        if(custom) {
          color=mix(vec3(.035,.05,.065),vec3(.85,.9,1.),lines);
          alpha=shadow*.44+ao+lines*fade*.62;
        }
        gl_FragColor=vec4(color,alpha*groundFade);
      }`
  }
  const floor=new T.Mesh(new T.PlaneGeometry(1,1),mat)
  floor.receiveShadow=true
  floor.renderOrder=-5
  scene.add(floor)
  let image=null,style=0
  function change(id) {
    if (id===4 && !image) return
    style=id
    const preset=styles[id]||styles[0]
    uniforms.skyTex.value=id===4?image:textures[id]
    uniforms.custom.value=id===4
    uniforms.styleId.value=id
    uniforms.horizon.value=vector(id===3?'#503d59':preset.sky[2])
    ;['toneA','toneB','lineColor'].forEach((name,i)=>uniforms[name].value=vector(preset.ground[i]))
  }
  change(0)
  return {uniforms,change,
    setImage(img){image?.dispose();image=texture(img);change(4)},
    update(camera,unit,floorZ=0) {
      sky.position.copy(camera.position)
      sky.scale.setScalar(camera.far*.5)
      floor.position.set(camera.position.x,camera.position.y,floorZ)
      floor.scale.setScalar(camera.far*2)
      uniforms.scale.value=unit
      uniforms.aspect.value=camera.aspect
      uniforms.groundFade.value=T.MathUtils.smoothstep(camera.position.z-floorZ,0,unit*.035)
      if(style===4) {
        const ratio=camera.aspect*image.image.height/image.image.width
        uniforms.cover.value.set(Math.min(1,ratio),Math.min(1,1/ratio))
      }
    }
  }
}
