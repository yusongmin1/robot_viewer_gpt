import {Vector3} from 'three'

const $=id=>document.getElementById(id)
const pressed=(node,value)=>node.setAttribute('aria-pressed',String(value))
function element(tag,cls,text){
  const node=document.createElement(tag)
  node.className=cls
  if(text!=null)node.textContent=text
  return node
}
const position=frame=>new Vector3().setFromMatrixPosition(frame.matrixWorld)
const mint='#61f3ce',orange='#ffbd72'
const types={free:'自由',fixed:'固定',ball:'球形',slide:'滑动',prismatic:'滑动',hinge:'旋转',revolute:'旋转',continuous:'连续'}

export function measurements(show,redraw,selectLink){
  const canvas=$('dimensions'),ctx=canvas.getContext('2d')
  let frames=[],anchors=[],rows=[],checks=[],a,b,next=0,mode='link',active=false
  let changed=true,segments=[],revision=-1
  const fmt=value=>{
    const unit=$('lengthUnit').value
    const [factor,precision]={m:[1,4],cm:[100,2],mm:[1000,1]}[unit]
    return (value*factor).toFixed(precision)+' '+unit
  }
  function refresh(){
    const link=mode==='link',valid=link?frames.length>=2:anchors.length>0
    if(!valid)active=false
    $('endpoints').hidden=$('hierarchy').hidden=!link
    $('jointOptions').hidden=$('heights').hidden=link
    $('linkMode').disabled=$('distanceToggle').disabled=frames.length<2
    $('jointMode').disabled=$('heightToggle').disabled=!anchors.length
    $('measureAction').disabled=!valid
    $('measureAction').textContent=active?'结束测量':link?'开始测距':'显示离地高度'
    pressed($('linkMode'),link);pressed($('jointMode'),!link)
    pressed($('distanceToggle'),link&&active);pressed($('heightToggle'),!link&&active)
    $('readout').hidden=canvas.hidden=!active
    $('delta').hidden=!active
    $('pairHint').textContent=frames.length<2?'至少需要两个连杆才能测距':next?'已选 A，请点击第二个连杆':'点击两个连杆名或用上方选框测距'
    for(const [index,id] of ['fromLink','toLink'].entries()){
      const select=$(id)
      select.disabled=frames.length<2
      select.value=String(index?b:a)
      for(const option of select.options)option.disabled=Number(option.value)===(index?a:b)
    }
    rows.forEach((row,i)=>{
      row.dataset.endpoint=active&&link&&i===b?'B':(active||next)&&link&&i===a?'A':''
    })
    changed=true
    redraw()
  }
  function start(kind){
    mode=kind;next=0;active=true
    if(kind==='joint'&&!checks.some(c=>c.checked))checks.forEach(c=>c.checked=true)
    refresh()
  }
  function stop(){
    active=false;next=0
    refresh()
  }
  function choose(i){
    if(!next){
      active=false
      if(b===i)b=a
      a=i;next=1
    }else if(i!==a){
      b=i;next=0;active=true
    }
    refresh()
  }
  function buildTree(){
    const tree=$('hierarchy')
    tree.replaceChildren()
    const children=frames.map(()=>[]),roots=[]
    frames.forEach((frame,i)=>(children[frame.userData.parentIndex]||roots).push(i))
    rows=[]
    function append(parent,i,depth){
      const frame=frames[i],joint=frame.userData.joint
      const node=element('div','tree-node')
      const row=rows[i]=element('div','tree-row')
      row.dataset.linkIndex=i
      row.style.paddingLeft=Math.min(8,depth)*13+'px'
      const items=element('div','branches')
      const arrow=element('button','branch-arrow',children[i].length?'▾':'·')
      arrow.disabled=!children[i].length
      arrow.setAttribute('aria-label','展开或收起 '+frame.name)
      arrow.setAttribute('aria-expanded','true')
      arrow.onclick=()=>{
        items.hidden=!items.hidden
        arrow.textContent=items.hidden?'▸':'▾'
        arrow.setAttribute('aria-expanded',String(!items.hidden))
      }
      const name=element('button','link-name')
      name.title=frame.name+(joint?' · '+joint:'')
      name.append(element('span','',frame.name))
      if(joint)name.append(element('small','',joint))
      name.onclick=()=>{selectLink(i);if(frames.length>=2)choose(i)}
      row.append(arrow,name)
      node.append(row,items);parent.append(node)
      for(const child of children[i])append(items,child,depth+1)
    }
    roots.forEach(i=>append(tree,i,0))
    if(!frames.length)tree.append(element('p','empty','模型仅包含世界几何体'))
    a=roots[0]??0
    b=a
    while(children[b]?.length)b=children[b][0]
    if(b===a)b=frames.length>1?(a===0?1:0):-1
    for(const id of ['fromLink','toLink'])$(id).replaceChildren(...frames.map((f,i)=>new Option(f.name,String(i))))
  }
  function buildHeights(){
    $('heights').replaceChildren()
    checks=anchors.map(({name,type},i)=>{
      const label=element('label','height-row')
      const check=element('input','')
      check.type='checkbox'
      check.checked=!['free','fixed'].includes(type)
      check.onchange=()=>{active=checks.some(c=>c.checked);refresh()}
      const title=element('span','',name)
      title.title=name
      title.append(element('small','',(i+1)+' · '+(types[type]||type)))
      label.append(check,title,element('output','','—'))
      $('heights').append(label)
      return check
    })
  }
  function bind(model){
    frames=model.inspection.frames
    anchors=model.inspection.anchors
    mode='link'
    buildTree();buildHeights();stop()
    $('hierarchy').scrollTop=$('heights').scrollTop=0
  }
  $('fromLink').onchange=e=>{a=Number(e.target.value);start('link')}
  $('toLink').onchange=e=>{b=Number(e.target.value);start('link')}
  $('lengthUnit').onchange=refresh
  $('linkMode').onclick=()=>start('link')
  $('jointMode').onclick=()=>start('joint')
  $('measureAction').onclick=()=>active?stop():start(mode)
  $('stopMeasure').onclick=stop
  $('measureDetails').onclick=show
  $('allHeights').onclick=()=>{checks.forEach(c=>c.checked=true);start('joint')}
  $('noHeights').onclick=()=>{checks.forEach(c=>c.checked=false);stop()}
  for(const [id,kind] of [['distanceToggle','link'],['heightToggle','joint']]){
    $(id).onclick=()=>{
      if(active&&mode===kind&&!$('structure').hidden){stop();return}
      start(kind);show()
    }
  }
  function update(terrain){
    segments=[]
    if(mode==='link'&&active){
      const p=position(frames[a]),q=position(frames[b])
      const d=q.clone().sub(p),value=fmt(d.length())
      $('measureNames').textContent=frames[a].name+' ↔ '+frames[b].name
      $('measureValue').textContent=value
      $('delta').textContent=['x','y','z'].map(k=>'Δ'+k.toUpperCase()+'  '+fmt(d[k])).join('\n')
      segments.push({p,q,value})
    }else if(mode==='joint'){
      anchors.forEach(({frame,name},i)=>{
        const p=position(frame),q=p.clone()
        q.z=terrain?.groundAt(p)??0
        const value=fmt(p.z-q.z)
        const output=checks[i].parentNode.lastChild
        if(output.textContent!==value)output.textContent=value
        if(active&&checks[i].checked)segments.push({p,q,value,id:i+1,name,d:p.z-q.z})
      })
      if(segments.length){
        const low=segments.reduce((a,b)=>a.d<b.d?a:b)
        $('measureNames').textContent=segments.length===1?low.name+' 离地':segments.length+' 个关节 · 最低 '+low.name
        $('measureValue').textContent=low.value
        $('delta').textContent='已标注 '+segments.length+' / '+anchors.length+' 个关节'
      }
    }
    $('measureNames').title=$('measureNames').textContent
  }
  function paint(camera,terrain,version){
    if(!active&&mode!=='joint')return
    if(changed||version!==revision){
      update(terrain);revision=version;changed=false
    }
    if(!active)return
    const w=canvas.clientWidth,h=canvas.clientHeight,dpr=Math.min(devicePixelRatio,2)
    if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){
      canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr)
    }
    ctx.setTransform(dpr,0,0,dpr,0,0)
    ctx.clearRect(0,0,w,h)
    drawLabels(ctx,camera,w,h,segments)
  }
  return {bind,paint}
}

// Draw in screen space so annotation text stays legible across zoom levels.
function drawLabels(ctx,camera,w,h,segments){
  function project(point){
    const v=point.clone().project(camera)
    return {x:(1+v.x)*w/2,y:(1-v.y)*h/2,z:v.z}
  }
  function line(p,q,color,width,dash=[]){
    ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.lineTo(q.x,q.y)
    ctx.lineWidth=width;ctx.strokeStyle=color;ctx.setLineDash(dash);ctx.stroke();ctx.setLineDash([])
  }
  function point(p,color,letter){
    ctx.beginPath();ctx.arc(p.x,p.y,letter?10:4,0,2*Math.PI)
    ctx.fillStyle=color;ctx.fill()
    ctx.strokeStyle='#0a1926';ctx.lineWidth=2;ctx.stroke()
    if(letter){ctx.fillStyle='#0a1926';ctx.fillText(letter,p.x,p.y+1)}
  }
  ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='bold 12px monospace'
  const labels=[],used=[]
  for(const {p,q,value,id} of segments){
    const a=project(p),b=project(q)
    if(Math.abs(a.z)>1||Math.abs(b.z)>1)continue
    const mid={x:(a.x+b.x)/2,y:(a.y+b.y)/2}
    if(mid.x<0||mid.y<0||mid.x>w||mid.y>h)continue
    line(a,b,'#081621c9',4)
    line(a,b,mint,2,id?[5,3]:[])
    point(a,mint,id?'':'A');point(b,orange,id?'':'B')
    labels.push({mid,text:id?(segments.length>1?'#'+id+'  ':'')+value:value})
  }
  for(const {mid,text} of labels){
    const half=ctx.measureText(text).width/2+9
    let x=Math.min(w-half-4,Math.max(half+4,mid.x)),y=mid.y-21
    for(let i=0;i<24;i++){
      const candidate=mid.y-22+(i%2?1:-1)*Math.ceil(i/2)*28
      if(candidate<14||candidate>h-14)continue
      if(!used.some(r=>Math.abs(r.x-x)<r.half+half+3&&Math.abs(r.y-candidate)<27)){
        y=candidate;break
      }
    }
    used.push({x,y,half})
    line(mid,{x,y},'#13252c',3);line(mid,{x,y},mint,1)
    ctx.beginPath();ctx.roundRect(x-half,y-12,2*half,24,6)
    ctx.fillStyle='#0c1a27f5';ctx.fill();ctx.lineWidth=1;ctx.strokeStyle=mint;ctx.stroke()
    ctx.fillStyle='#cbfff0';ctx.fillText(text,x,y+1)
  }
}
