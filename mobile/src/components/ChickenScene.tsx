/* eslint-disable @typescript-eslint/no-require-imports */
import { useEffect, useState } from 'react';
import { Animated, Image, ImageBackground, StyleSheet, Text, View } from 'react-native';

type Props={step:number;phase:'idle'|'playing'|'won'|'lost';multiplier:number;stake:number};
const money=(n:number)=>`${Math.floor(n).toLocaleString('fr-FR')} F`;
function odds(step:number){let survival=1;for(let i=1;i<=step;i++)survival*=1-(.12+(i-1)*.005);return (.96/survival).toFixed(2);}
export function ChickenScene({step,phase,multiplier,stake}:Props){
 const [offset]=useState(()=>new Animated.Value(0));
 useEffect(()=>{const animation=Animated.timing(offset,{toValue:Math.max(0,step*85-75),duration:450,useNativeDriver:true});animation.start();return()=>animation.stop();},[step,offset]);
 return <View style={s.scene}><Animated.View style={[s.world,{transform:[{translateX:Animated.multiply(offset,-1)}]}]}>
  <ImageBackground source={require('../../assets/chicken/runway.jpg')} resizeMode="stretch" style={s.track}>
   <Image alt="" source={require('../../assets/chicken/start-zone.webp')} style={s.start}/>
   {Array.from({length:24},(_,i)=><View key={i} style={[s.column,{left:170+i*85}]}><View style={s.dash}/><View style={[s.coin,i<step&&s.coinPassed]}><Text style={s.coinText}>{odds(i+1)}x</Text></View></View>)}
   {[3,6,10,15,19,22].map((n,i)=><Image alt="" key={n} source={require('../../assets/chicken/obstacle.webp')} style={{position:'absolute',left:135+n*85,top:i%2?56:100,width:72,height:55,opacity:.48}} resizeMode="contain"/>)}
   <Animated.Image source={require('../../assets/chicken/chicken.webp')} resizeMode="contain" style={[s.chicken,{left:step===0?45:130+(step-1)*85,opacity:phase==='lost'?.65:1}]} />
  </ImageBackground>
 </Animated.View><Text style={s.counter}>{step}/24</Text>{phase==='idle'?<View style={s.result}><Text style={s.caption}>PRÊT AU DÉCOLLAGE ?</Text><Text style={s.title}>Traverse la piste.{'\n'}Encaisse à temps.</Text></View>:phase==='playing'?<View style={s.chip}><Text style={s.title}>{money(stake*multiplier)}  ·  {multiplier.toFixed(2)}x</Text></View>:<View style={s.result}><Text style={s.caption}>{phase==='won'?'BIEN JOUÉ !':'OH NON !'}</Text><Text style={s.title}>{phase==='won'?`${multiplier.toFixed(2)}x`:'Envolé !'}</Text><Text style={s.caption}>{phase==='won'?`+ ${money(stake*multiplier)}`:'La mise est perdue'}</Text></View>}</View>;
}
const s=StyleSheet.create({scene:{height:300,overflow:'hidden',backgroundColor:'#242130'},world:{position:'absolute',left:0,top:0},track:{width:2300,height:300},start:{position:'absolute',width:125,height:300,left:0,top:0},column:{position:'absolute',top:25,bottom:25,width:65,alignItems:'center',justifyContent:'space-between'},dash:{width:5,height:140,borderLeftWidth:4,borderStyle:'dashed',borderColor:'#c9c4d570'},coin:{width:62,height:62,borderRadius:31,borderWidth:3,borderColor:'#b1acbf',backgroundColor:'#7a768c',alignItems:'center',justifyContent:'center'},coinPassed:{backgroundColor:'#e8aa28',borderColor:'#ffda75'},coinText:{color:'#fff',fontSize:11,fontWeight:'900',textShadowColor:'#111',textShadowRadius:3},chicken:{position:'absolute',width:80,height:125,top:120},counter:{position:'absolute',top:12,right:14,color:'#fff',fontWeight:'900',backgroundColor:'#14121caa',overflow:'hidden',borderRadius:10,padding:8},result:{position:'absolute',left:0,right:0,top:25,alignItems:'center'},caption:{color:'#fff',fontSize:12,fontWeight:'800',textShadowColor:'#000',textShadowRadius:4},title:{color:'#fff',fontSize:21,fontWeight:'900',textAlign:'center',textShadowColor:'#000',textShadowRadius:4},chip:{position:'absolute',left:0,right:0,top:12,alignItems:'center'}});
