import {expect,test} from "bun:test";
import {chatDockPlan} from "./chat-dock";
const base={horizontalDock:true,layoutHeight:720,visibleTop:0,visibleBottom:720,dockTop:638.5,pageTop:224,composerHeight:194.8};
test("enlarged mobile chat reserves measured dock and keeps compositor in normal flow",()=>{
 expect(chatDockPlan(base)).toEqual({mode:"dock",height:406,reserve:90});
 expect(chatDockPlan({...base,layoutHeight:640,visibleBottom:640,dockTop:562,pageTop:205,composerHeight:170})).toEqual({mode:"dock",height:349,reserve:86});
});
test("keyboard/very short screen falls back to accessible flow, rail stays unchanged",()=>{
 expect(chatDockPlan({...base,visibleBottom:340})).toEqual({mode:"scroll",height:0,reserve:90});
 expect(chatDockPlan({...base,horizontalDock:false})).toEqual({mode:"rail",height:0,reserve:0});
 expect(chatDockPlan({...base,pageTop:NaN})).toEqual({mode:"scroll",height:0,reserve:90});
});

test("panned IME visual viewport cannot fit a dock just because its bottom is high",()=>{
 expect(chatDockPlan({...base,visibleTop:455,visibleBottom:705})).toEqual({mode:"scroll",height:0,reserve:90});
});

test("moderate IME pan cannot use a dock anchored above visual viewport; tiny offset is tolerated",()=>{
 expect(chatDockPlan({...base,layoutHeight:1000,dockTop:920,visibleTop:500,visibleBottom:940})).toEqual({mode:"scroll",height:0,reserve:88});
 expect(chatDockPlan({...base,visibleTop:0.5})).toEqual({mode:"dock",height:406,reserve:90});
});
