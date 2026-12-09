import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {promises as fs} from 'node:fs';
import {randomBytes,randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {freshGame,reducer} from './src/game.js';
import {validGame} from './src/storage.js';
import {chooseAiTurnAction,chooseAiOverflowAction,chooseAiReaction} from './src/ai.js';

const root=path.dirname(fileURLToPath(import.meta.url));
const dataDir=path.join(root,'data');
const stateFile=path.join(dataDir,'lan-state.json');
const port=Number(process.env.PORT)||5173;
let room=null;
let saves=[];
const streams=new Set();
let persistQueue=Promise.resolve();
let aiBusy=false;
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.mp3':'audio/mpeg','.ico':'image/x-icon'};
const token=()=>randomBytes(24).toString('base64url');

function persist(){
 const snapshot=JSON.stringify({room,saves});
 persistQueue=persistQueue.catch(()=>{}).then(async()=>{
  await fs.mkdir(dataDir,{recursive:true});
  const temp=`${stateFile}.${process.pid}.tmp`;
  await fs.writeFile(temp,snapshot,{encoding:'utf8'});
  await fs.rename(temp,stateFile);
 });
 return persistQueue;
}
async function restore(){
 try{const saved=JSON.parse(await fs.readFile(stateFile,'utf8'));if(Array.isArray(saved.saves))saves=saved.saves.filter(x=>x&&typeof x.id==='string'&&validGame(x.game)).slice(0,10);if(saved.room&&Array.isArray(saved.room.players)&&(!saved.room.game||validGame(saved.room.game)))room=saved.room;}
 catch{}
}
function sessionFor(req){const t=new URL(req.url,'http://localhost').searchParams.get('token')||req.headers['x-game-token'];return room?.players?.find(p=>p.token===t)||null;}
function roomView(){return room?{id:room.id,code:room.code,status:'lobby',players:room.players.map(({id,name})=>({id,name})),ownerId:room.players.find(p=>p.token===room.owner)?.id}:null;}
function publicGame(session){if(!room)return null;if(!room.game)return {room:roomView()};const copy=structuredClone(room.game);copy.players=copy.players.map(p=>({...p,skillHandCount:p.skillHand.length,skillHand:p.id===session?.id?p.skillHand:[]}));copy.multiplayer={roomId:room.id,roomCode:room.code,players:room.players.map(({id,name})=>({id,name})),ownerId:room.players.find(p=>p.token===room.owner)?.id,viewerId:session?.id??null};return copy;}
function broadcast(){for(const stream of streams){const session=room?.players?.find(p=>p.token===stream.token);if(!session){stream.res.write('event: state\ndata: null\n\n');continue;}stream.res.write(`event: state\ndata: ${JSON.stringify(publicGame(session))}\n\n`);}}
function send(res,status,body){res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','access-control-allow-origin':'*'});res.end(JSON.stringify(body));}
async function body(req){let raw='';for await(const chunk of req)raw+=chunk;if(raw.length>1_000_000)throw new Error('request too large');return raw?JSON.parse(raw):{};}
function netAddresses(){return Object.values(os.networkInterfaces()).flat().filter(x=>x&&!x.internal&&x.family==='IPv4').map(x=>x.address);}
function joinRoom(name){if(!room)throw new Error('目前沒有可加入的主機。');const clean=String(name||'').trim().slice(0,24);if(!clean)throw new Error('請輸入玩家名稱。');if(room.players.length>=4)throw new Error('房間已滿，最多 4 位玩家。');if(room.game)throw new Error('遊戲已開始，無法加入新座位。');const player={id:room.players.length,name:clean,token:token()};room.players.push(player);return player;}
async function commitGameAction(action){
 if(!room?.game)return false;
 const previous=room.game;
 const prepared=action.type==='ROLL'?{...action,dice:Array.from({length:previous.players[previous.turn].diceCount??2},()=>1+Math.floor(Math.random()*6)),eventIndex:Math.floor(Math.random()*8)}:action;
 const next=reducer(previous,prepared);if(next===previous)return false;
 room.game=next;
 try{await persist();}catch(error){room.game=previous;throw error;}
 broadcast();return true;
}

const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url,'http://localhost');
 try{
  if(req.method==='OPTIONS'){res.writeHead(204,{'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'content-type,x-game-token'});return res.end();}
  if(url.pathname.startsWith('/api/')){
   if(req.method==='GET'&&url.pathname==='/api/status')return send(res,200,{room:publicGame(sessionFor(req)),addresses:netAddresses(),port});
   if(req.method==='GET'&&url.pathname==='/api/saves')return send(res,200,{saves:saves.map(({id,name,savedAt,game})=>({id,name,savedAt,round:game.round,players:game.players.map(p=>p.name),humanCount:game.players.filter(p=>p.human!==false).length}))});
   if(req.method==='GET'&&url.pathname==='/api/events'){
    const session=sessionFor(req);if(!session)return send(res,401,{error:'請先加入房間。'});
    res.writeHead(200,{'content-type':'text/event-stream; charset=utf-8','cache-control':'no-cache, no-transform','connection':'keep-alive','access-control-allow-origin':'*'});res.write('retry: 1500\n');const entry={res,token:session.token};streams.add(entry);res.write(`event: state\ndata: ${JSON.stringify(publicGame(session))}\n\n`);res.on('close',()=>streams.delete(entry));return;
   }
   if(req.method==='POST'&&url.pathname==='/api/host'){
    const b=await body(req);if(room&&b.token===room.owner){const existing=room.players.find(p=>p.token===room.owner);if(existing)return send(res,200,{room:roomView(),token:existing.token,addresses:netAddresses(),port});}if(room?.game&&room.game.stage!=='finished')return send(res,409,{error:'目前已有進行中的網路遊戲，請先繼續該紀錄。'});
    const name=String(b.name||'主機玩家').trim().slice(0,24)||'主機玩家';const p={id:0,name,token:token()};room={id:randomUUID(),code:randomBytes(3).toString('hex').toUpperCase(),owner:p.token,players:[p],game:null};await persist();broadcast();return send(res,200,{room:roomView(),token:p.token,addresses:netAddresses(),port});
   }
   if(req.method==='POST'&&url.pathname==='/api/join'){
    const b=await body(req);const p=joinRoom(b.name);await persist();broadcast();return send(res,200,{room:roomView(),token:p.token,playerId:p.id});
   }
   if(req.method==='POST'&&url.pathname==='/api/rejoin'){
    const b=await body(req),p=room?.players?.find(x=>x.token===b.token);if(!p)return send(res,404,{error:'找不到先前加入的玩家座位。'});return send(res,200,{room:roomView(),token:p.token,playerId:p.id});
   }
   if(req.method==='POST'&&url.pathname==='/api/host/start'){
    const s=sessionFor(req);if(!s||s.token!==room?.owner)return send(res,403,{error:'只有主機可以開始遊戲。'});if(!room.players.length)return send(res,409,{error:'至少需要主機玩家。'});
    if(room.game&&room.game.stage!=='finished')return send(res,409,{error:'此房間已有進行中的對局，請返回該對局或先完成後再開新局。'});
    const b=await body(req),requested=Math.max(2,Math.min(4,Math.floor(Number(b.config?.count)||room.players.length)));
    if(requested<room.players.length)return send(res,409,{error:`已有 ${room.players.length} 位真人玩家加入，遊戲人數不能少於目前人數。`});
    const players=Array.from({length:requested},(_,id)=>{const joined=room.players[id],configured=b.config?.players?.[id]||{};return {name:joined?.name||configured.name,human:!!joined,color:configured.color};});
    room.game=freshGame({...b.config,count:requested,players});await persist();broadcast();return send(res,200,{ok:true});
   }
   if(req.method==='POST'&&url.pathname==='/api/host/continue'){
    const s=sessionFor(req);if(!s||s.token!==room?.owner)return send(res,403,{error:'只有主機可以繼續紀錄。'});if(room.game&&room.game.stage!=='finished')return send(res,409,{error:'此房間已有進行中的對局，請返回該對局後再載入其他紀錄。'});const b=await body(req),saved=saves.find(x=>x.id===b.id);if(!saved)return send(res,404,{error:'找不到這筆遊戲紀錄。'});if(room.players.length>saved.game.players.length)return send(res,409,{error:`此紀錄最多有 ${saved.game.players.length} 個玩家座位，請減少加入人數。`});
    room.game=structuredClone(saved.game);room.game.players=room.game.players.map((p,i)=>({...p,name:room.players[i]?.name||p.name,human:i<room.players.length}));room.game.multiplayer=undefined;await persist();broadcast();return send(res,200,{ok:true});
   }
   if(req.method==='POST'&&url.pathname==='/api/action'){
    const s=sessionFor(req);if(!s||!room?.game)return send(res,401,{error:'請先加入進行中的遊戲。'});const b=await body(req),a=b.action;if(!a||typeof a.type!=='string')return send(res,400,{error:'無效的遊戲動作。'});
    if(['NEW','LOAD','STEP'].includes(a.type))return send(res,403,{error:'此動作由主機伺服器處理。'});
    const required=a.type==='RESPOND_SKILL'?room.game.pendingSkill?.targetId:room.game.turn;if(required!==s.id)return send(res,403,{error:'目前不是你的操作回合。'});
    const changed=await commitGameAction(a);if(!changed)return send(res,409,{error:'這個動作目前無法執行。'});return send(res,200,{ok:true});
   }
   if(req.method==='POST'&&url.pathname==='/api/save'){
    const s=sessionFor(req);if(!s||s.token!==room?.owner||!room.game)return send(res,403,{error:'只有正在進行遊戲的主機可以建立紀錄。'});const b=await body(req);saves=[{id:randomUUID(),name:String(b.name||`回合 ${room.game.round}`).trim().slice(0,60)||`回合 ${room.game.round}`,savedAt:Date.now(),game:structuredClone(room.game)},...saves].slice(0,10);await persist();return send(res,200,{ok:true});
   }
   return send(res,404,{error:'找不到此服務。'});
  }
  const decoded=decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname);const file=path.resolve(root,'dist',`.${decoded}`);if(!file.startsWith(path.resolve(root,'dist')+path.sep))return send(res,403,{error:'forbidden'});
  let bytes;try{bytes=await fs.readFile(file);}catch{return send(res,404,{error:'尚未建置網頁，請執行 npm run lan。'});}res.writeHead(200,{'content-type':mime[path.extname(file)]||'application/octet-stream','cache-control':path.basename(file)==='index.html'?'no-cache':'public, max-age=3600'});res.end(bytes);
 }catch(error){if(!res.headersSent)send(res,400,{error:error.message||'請求失敗。'});else res.end();}
});

await restore();
server.listen(port,'0.0.0.0',()=>{console.log(`城市大亨區網伺服器已啟動：`);for(const address of netAddresses())console.log(`  http://${address}:${port}`);console.log(`  本機 http://localhost:${port}`);});

setInterval(async()=>{if(!room?.game||room.game.stage!=='moving')return;const next=reducer(room.game,{type:'STEP'});if(next!==room.game){room.game=next;try{await persist();}catch(error){console.error('遊戲進度保存失敗',error);}broadcast();}},330);
setInterval(async()=>{
 if(aiBusy||!room?.game)return;
 const game=room.game;
 const action=game.pendingSkill?chooseAiReaction(game):game.skillOverflow?chooseAiOverflowAction(game):game.stage==='moving'||game.stage==='finished'?null:chooseAiTurnAction(game);
 if(!action)return;
 aiBusy=true;try{await commitGameAction(action);}catch(error){console.error('電腦玩家動作失敗',error);}finally{aiBusy=false;}
},900);
setInterval(()=>{for(const entry of streams)entry.res.write(': keepalive\n\n');},15000);
