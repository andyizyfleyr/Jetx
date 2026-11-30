/* eslint-disable @typescript-eslint/no-require-imports -- React Native static assets */
import { useEffect, useState } from 'react';
import { Animated, Image, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Path, Circle, Rect, G } from 'react-native-svg';
import { useGame } from '../store/game';
import { flightVisual } from '../lib/flightVisual';

/** The native scene follows the same flight timeline and uses the website artwork. */
export function Scene() {
  const [size,setSize]=useState({width:0,height:0});
  const {phase,multiplier,animations}=useGame();
  const [spaceMix]=useState(()=>new Animated.Value(phase==='CRASHED'?1:0));
  const [escape]=useState(()=>new Animated.Value(phase==='CRASHED'?1:0));
  useEffect(() => {
    const toSpace=phase==='CRASHED';
    if (phase==='FLYING') escape.setValue(0);
    if (phase==='WAITING') escape.setValue(0);
    const transition=Animated.timing(spaceMix,{toValue:toSpace?1:0,duration:animations?420:0,useNativeDriver:true});
    transition.start();
    let flightExit: Animated.CompositeAnimation | undefined;
    if(toSpace) { flightExit=Animated.timing(escape,{toValue:1,duration:animations?500:0,useNativeDriver:true}); flightExit.start(); }
    return ()=>{transition.stop();flightExit?.stop();};
  },[phase,animations,spaceMix,escape]);
  const {width:w,height:h}=size; const {distance,ascent,x,y,rotation}=flightVisual(multiplier,animations);
  const wrap=(n:number,max:number)=>((n%max)+max)%max;
  const skyScale=Math.max(w/2560,h/1772)*1.35, iw=2560*skyScale, ih=1772*skyScale;
  const skyLeft=(w-iw)/2+Math.sin(distance*.09)*Math.max(0,(iw-w)/2)*.7;
  const skyTop=(h-ih)/2+(ascent*2-1)*Math.max(0,(ih-h)/2)*.8;
  const spaceScale=Math.max(w/768,h/1376)*1.12, sw=768*spaceScale, sh=1376*spaceScale;
  return <View style={StyleSheet.absoluteFill} onLayout={e=>setSize(e.nativeEvent.layout)} pointerEvents="none">
    <Image alt="" source={require('../../assets/game/sky-purple.jpg')} resizeMode="stretch" style={{position:'absolute',left:skyLeft,top:skyTop,width:iw,height:ih}}/>
    <Animated.Image source={require('../../assets/game/sky-space.jpg')} resizeMode="stretch" style={{position:'absolute',left:(w-sw)/2,top:(h-sh)/2,width:sw,height:sh,opacity:spaceMix}} />
    {w>0 && <>
      <Animated.View style={[StyleSheet.absoluteFill,{opacity:spaceMix.interpolate({inputRange:[0,1],outputRange:[1,0]})}]}>
        {[0,1,2,3,4].map(i=>{const cw=w*(.5+(i%3)*.18), cx=wrap(i*w*.37-distance*(24+i*9),w+cw)-cw/2; return <Image alt="" key={i} source={require('../../assets/game/cloud.webp')} resizeMode="contain" style={{position:'absolute',width:cw,height:cw*511/1100,left:cx-cw/2,top:h*(.25+(i%3)*.16)+ascent*h*(.1+i*.025)-cw*511/2200,opacity:[.20,.27,.18,.25,.16][i]}}/>;})}
        <Svg width={w} height={h} style={StyleSheet.absoluteFill}>{[0,1,2,3,4].map(i=>{const px=wrap(w*(.08+i*.21)+Math.sin(distance*.4+i)*5-distance*(1+i*.3)+w*.1,w*1.2)-w*.1, py=h*.25+wrap(distance*(3+i*.5)+i*19,h*.3);return <G key={i} x={px} y={py} scale={.45+(i%3)*.12}><Path d="M-20 0 C-19 -19 19 -19 20 0 Q15 3 10 0 Q5 3 0 0 Q-5 3 -10 0 Q-15 3 -20 0" fill={i%2?'#777181':'#4b465d'}/><Path d="M-20 0 L0 25 L20 0 M-10 0 L0 25 L10 0" stroke="#ccc3ce" strokeWidth="0.7"/><Circle cx="0" cy="27" r="2.5" fill="#252431"/><Rect x="-2" y="29" width="4" height="7" fill="#252431"/><Path d="M-1 35 L-4 41 M1 35 L4 41" stroke="#252431" strokeWidth="2"/></G>;})}</Svg>
      </Animated.View>
      {phase !== 'WAITING' && <Animated.View style={[StyleSheet.absoluteFill,{opacity:escape.interpolate({inputRange:[0,1],outputRange:[1,0]}),transform:[{translateX:escape.interpolate({inputRange:[0,1],outputRange:[0,w*.85]})},{translateY:escape.interpolate({inputRange:[0,1],outputRange:[0,-h*.25]})}]}]}><Svg width={w} height={h} style={StyleSheet.absoluteFill}><G x={w*x} y={h*y} rotation={rotation*180/Math.PI}><Path d={`M${-w*.32} ${-w*.018} L${-w*.55} 0 L${-w*.32} ${w*.018} Z`} fill="#ff6922" opacity={.55}/><Path d={`M${-w*.32} ${-w*.010} L${-w*.50} 0 L${-w*.32} ${w*.010} Z`} fill="#ffa93d" opacity={.9}/><Path d={`M${-w*.32} ${-w*.004} L${-w*.43} 0 L${-w*.32} ${w*.004} Z`} fill="#fff4b0"/></G></Svg><Image alt="" source={require('../../assets/game/plane.webp')} resizeMode="contain" style={{position:'absolute',width:w*.68,height:w*.34,left:w*x-w*.34,top:h*y-w*.17,transform:[{rotate:`${rotation}rad`}]}}/></Animated.View>}
      <Animated.View style={[StyleSheet.absoluteFill,{opacity:spaceMix}]}><Svg width={w} height={h} style={StyleSheet.absoluteFill}>{[0,1,2].map(i=><G key={i} x={w*(.12+i*.38)} y={h*(.31+i*.1)} scale={.45+i*.1} rotation={20+i*35}><Rect x="-7" y="-2" width="14" height="20" rx="4" fill="#d8e2ef"/><Path d="M-6 3 L-13 9 M6 3 L12 8 M-4 16 L-7 27 M4 16 L8 25" stroke="#c1d1e2" strokeWidth="5" strokeLinecap="round"/><Circle cy="-8" r="8" fill="#e5eef8"/><Circle cy="-8" r="5" fill="#344f72"/></G>)}{Array.from({length:24},(_,i)=><Circle key={i+3} cx={(i*83+17)%w} cy={(i*53+19)%h} r={i%5===0?1.4:.7} fill="#c9dcff" opacity={.5}/>)}</Svg></Animated.View>
    </>}
    <LinearGradient colors={['#090c1780','transparent','transparent','#0d0f18d4']} locations={[0,.27,.65,1]} style={StyleSheet.absoluteFill}/>
  </View>;
}
