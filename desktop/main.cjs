const {app,BrowserWindow,dialog,utilityProcess}=require('electron');
const path=require('node:path');
let child,win;
async function start(){
 const root=app.getAppPath();
 const ffmpeg=require('ffmpeg-static').replace('app.asar'+path.sep,'app.asar.unpacked'+path.sep);
 const env={...process.env,NODE_ENV:'production',MP3FLOW_DESKTOP:'1',MP3FLOW_FFMPEG:ffmpeg,MP3FLOW_DIST:path.join(root,'dist')};
 delete env.YOUTUBE_COOKIES;
 child=utilityProcess.fork(path.join(root,'server.mjs'),[],{env,stdio:'pipe'});
 const port=await new Promise((resolve,reject)=>{
 let output=''; const timer=setTimeout(()=>reject(new Error('Backend startup timed out')),30000);
 child.stdout.on('data',data=>{output+=data.toString();const m=output.match(/MP3FLOW_READY:(\d+)/);if(m){clearTimeout(timer);resolve(Number(m[1]));}});
 child.once('exit',code=>{clearTimeout(timer);reject(new Error('Backend exited: '+code));});
 });
 const origin='http://127.0.0.1:'+port;
 win=new BrowserWindow({width:1280,height:850,minWidth:800,minHeight:600,backgroundColor:'#0B0D10',webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true}});
 win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
 win.webContents.on('will-navigate',(event,url)=>{if(new URL(url).origin!==origin)event.preventDefault();});
 win.webContents.session.setPermissionRequestHandler((_wc,_permission,callback)=>callback(false));
 await win.loadURL(origin);
}
if(!app.requestSingleInstanceLock()){app.quit();}else{
 app.on('second-instance',()=>{if(win){if(win.isMinimized())win.restore();win.focus();}});
 app.whenReady().then(start).catch(error=>{dialog.showErrorBox('MP3Flow startup failed',String(error));app.quit();});
 app.on('window-all-closed',()=>app.quit());
 app.on('before-quit',()=>{if(child)child.kill();});
}
