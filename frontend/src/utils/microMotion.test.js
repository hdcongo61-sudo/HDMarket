import {describe,it,expect} from 'vitest';
import {holdCanConfirm,magneticOffset,originVariables,swipeTilt} from './microMotion';
describe('native micro-interaction math',()=>{
  it('requires a completed hold by the same pointer, released inside',()=>{
    const a={id:1,x:5,y:5,time:0};
    expect(holdCanConfirm(a,{id:1,x:5,y:5,time:749,inside:true})).toBe(false);
    expect(holdCanConfirm(a,{id:2,x:5,y:5,time:800,inside:true})).toBe(false);
    expect(holdCanConfirm(a,{id:1,x:40,y:5,time:800,inside:true})).toBe(false);
    expect(holdCanConfirm(a,{id:1,x:5,y:5,time:800,inside:false})).toBe(false);
    expect(holdCanConfirm(a,{id:1,x:10,y:5,time:800,inside:true})).toBe(true);
  });
  it('keeps magnetic displacement bounded and centered',()=>{
    const r={left:10,top:10,width:100,height:40};
    expect(magneticOffset(r,{x:60,y:30})).toEqual({x:0,y:0});
    expect(magneticOffset(r,{x:200,y:-100})).toEqual({x:4,y:-4});
  });
  it('tracks top and bottom origins while clamping clipped rectangles',()=>{
    expect(originVariables({left:10,top:20,width:40,height:40},{width:400,height:800})['--hd-origin-y']).toBe('5%');
    expect(originVariables({left:10,top:720,width:40,height:40},{width:400,height:800})['--hd-origin-y']).toBe('92.5%');
    expect(originVariables({left:-3,top:-5,width:40,height:40},{width:400,height:800})['--hd-clip-top']).toBe('0%');
  });
  it('tilts in the swipe direction, ignores vertical and long gaps, clamps speed',()=>{
    expect(swipeTilt({x:0,y:0,time:0},{x:100,y:0,time:10})).toBe(2.5);
    expect(swipeTilt({x:100,y:0,time:0},{x:0,y:0,time:10})).toBe(-2.5);
    expect(swipeTilt({x:0,y:0,time:0},{x:2,y:10,time:10})).toBe(0);
    expect(swipeTilt({x:0,y:0,time:0},{x:100,y:0,time:300})).toBe(0);
  });
});
