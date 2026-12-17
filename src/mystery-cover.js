// Lightweight original 3D fabric cover. Local bus axes: X width, Y height, Z length.
// The real vehicle is hidden separately, so even cosmetic paint/emblems cannot leak.
import * as THREE from 'three';

export function buildMysteryCover(dims, markTexture) {
  const cover = new THREE.Group();
  cover.name = 'mystery-tarp';
  const n=96, halfW=dims.W*.5+.065, halfL=dims.Lz*.5+.045, H=dims.roofTop+.14;
  const rings=[
    [.065,1.03,1.015,.029], [.15,.99,1.005,.024],
    [H*.46,.965,.99,.018], [H*.70,.99,.99,.016],
    [H*.86,.98,.985,.013], [H*.95,.91,.96,.010],
    [H*.99,.76,.91,.007], [H*1.006,.51,.76,.003],
    [H*1.012,.18,.35,.001]
  ];
  const vertices=[], colors=[], indices=[];
  const hem=[], stitch=[];
  const base=new THREE.Color(0x848d9d), pale=new THREE.Color(0xb0b7c2), shade=new THREE.Color(0x626d80);
  // A rounded rectangular footprint with small ripples, not a rigid painted vehicle.
  for(let r=0;r<rings.length;r++){
    const [y,wx,lz,amp]=rings[r];
    for(let i=0;i<n;i++){
      const a=2*Math.PI*i/n, ca=Math.cos(a),sa=Math.sin(a);
      const rx=Math.sign(ca)*Math.pow(Math.abs(ca),.35);
      const rz=Math.sign(sa)*Math.pow(Math.abs(sa),.35);
      const long=rz*halfL, wide=rx*halfW;
      const fold=Math.sin(long*19+wide*5)*.65+Math.sin(long*33-wide*12)*.35;
      const endFold=Math.sin(wide*34+long*3)*.8;
      const corr=fold*Math.pow(Math.abs(ca),2)+endFold*Math.pow(Math.abs(sa),2);
      const x=wide*wx+Math.sign(ca)*amp*corr*Math.abs(ca);
      const z=long*lz+Math.sign(sa)*amp*corr*Math.abs(sa);
      const yy=y+(r===0?.027*Math.sin(a*13)+.014*Math.sin(a*27):Math.min(.012,amp)*corr);
      vertices.push(x,yy,z);
      const c=base.clone().lerp(r>=6?pale:shade,r>=6?.26:.20);
      c.multiplyScalar(1+(.10*corr)*(1-r/rings.length));
      colors.push(c.r,c.g,c.b);
      if(r===0){hem.push(new THREE.Vector3(x,yy+.008,z));stitch.push(new THREE.Vector3(x*1.001,yy+.025,z*1.001));}
    }
  }
  for(let r=0;r<rings.length-1;r++)for(let i=0;i<n;i++){
    const a=r*n+i,b=r*n+(i+1)%n,c=(r+1)*n+i,d=(r+1)*n+(i+1)%n;
    indices.push(a,c,b,b,c,d);
  }
  // Close the draped roof with a smooth cap.
  const top=vertices.length/3;
  vertices.push(0,H*1.015,0); colors.push(pale.r,pale.g,pale.b);
  for(let i=0;i<n;i++)indices.push((rings.length-1)*n+i,top,(rings.length-1)*n+(i+1)%n);
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geo.setIndex(indices);geo.computeVertexNormals();geo.computeBoundingSphere();
  const clothMat=new THREE.MeshStandardMaterial({vertexColors:true,color:0xffffff,roughness:.98,metalness:0,side:THREE.DoubleSide});
  const cloth=new THREE.Mesh(geo,clothMat);cloth.castShadow=true;cloth.receiveShadow=true;cover.add(cloth);
  for(const [points,color] of [[hem,0x4c5668],[stitch,0xadb6c2]]){
    const line=new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(points),new THREE.LineBasicMaterial({color,transparent:true,opacity:.8}));cover.add(line);
  }
  // White question mark and the forward chevron keep the puzzle direction readable.
  const mark=new THREE.Mesh(new THREE.PlaneGeometry(.70,Math.min(.96,dims.Lz*.86)),new THREE.MeshBasicMaterial({map:markTexture,transparent:true,depthWrite:false}));
  mark.rotation.x=-Math.PI/2;mark.position.set(0,H*1.015+.022,0);mark.renderOrder=4;cover.add(mark);
  cover.userData.clothMat=clothMat;cover.userData.coverHeight=H;
  return cover;
}
export function disposeMysteryCover(cover) {
  cover.traverse(o=>{if(o.geometry)o.geometry.dispose();if(o.material)o.material.dispose();});
}
