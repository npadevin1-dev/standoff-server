'use strict';
const net = require('net');
const protobuf = require('protobufjs');
const { v4: uuidv4 } = require('uuid');

const PORT = process.env.PORT || 5055;
const PHOTON_APP_ID = process.env.PHOTON_APP_ID || 'd730b2d8-b1b0-4aee-b408-aff698270235';
const PHOTON_REGION = process.env.PHOTON_REGION || 'eu';
const PHOTON_VERSION = process.env.PHOTON_VERSION || '0.10.11';

const PROTO_SCHEMA = `
syntax = "proto3";
package game;
message BinaryValue { oneof value { bool isNull = 1; bytes one = 2; bytes two = 3; } }
message RpcRequest { string id = 1; string service = 2; string method = 3; repeated BinaryValue serviceValue = 4; }
message RpcException { bytes id = 1; int32 code = 2; repeated BinaryValue params = 3; }
message RpcResponse { string id = 1; RpcException exception = 2; BinaryValue return = 3; }
message EventResponse { string id = 1; repeated BinaryValue serviceValue = 2; }
message ResponseMessage { RpcResponse rpcResponse = 1; EventResponse eventResponse = 2; }
message Handshake { string ticket = 1; }
message Player { string playerId = 1; string name = 2; string avatar = 3; int32 level = 4; string token = 5; int64 gold = 6; int64 silver = 7; }
message StorageEntry { string key = 1; string value = 2; }
message Storage { repeated StorageEntry entries = 1; }
`;

const players = new Map();
function newPlayer(token) {
  return { playerId: uuidv4().replace(/-/g,'').slice(0,16), name: 'Player_'+Math.floor(Math.random()*9999), avatar: '', level: 1, token, gold: 99999, silver: 99999 };
}

const root = protobuf.parse(PROTO_SCHEMA, { keepCase: true }).root;
const ResponseMessage = root.lookupType('game.ResponseMessage');
const RpcRequest = root.lookupType('game.RpcRequest');
const Handshake = root.lookupType('game.Handshake');
const Player = root.lookupType('game.Player');
const Storage = root.lookupType('game.Storage');

function i32be(n){return [(n>>>24)&255,(n>>>16)&255,(n>>>8)&255,n&255];}
function rI32(b,o){return ((b[o]<<24)|(b[o+1]<<16)|(b[o+2]<<8)|b[o+3])>>>0;}
function enc(T,o){return T.encode(T.create(o)).finish();}
function reply(s,rid,bytes,err){
  const r = err ? {id:rid,exception:{code:err,params:[]}} : {id:rid,return:bytes?{one:bytes}:{isNull:true}};
  const body = enc(ResponseMessage,{rpcResponse:r});
  s.write(Buffer.concat([Buffer.from(i32be(body.length)),body]));
}

function dispatch(s,req){
  const {id:rid,service,method,serviceValue:sv}=req;
  const k=(service+'.'+method).toLowerCase();
  console.log('[rpc]',k);
  try{
    if(k.includes('handshake')){const t=Handshake.decode(sv[0].one).ticket;s._tok=t;if(!players.has(t))players.set(t,newPlayer(t));reply(s,rid,null,null);}
    else if(k.includes('googleauth')||k.includes('authgoogle')){const p=newPlayer(uuidv4());players.set(p.token,p);s._tok=p.token;reply(s,rid,enc(Handshake,{ticket:p.token}),null);}
    else if(k.includes('getplayer')||k.includes('playerservice')){const p=players.get(s._tok)||newPlayer(s._tok||'g');reply(s,rid,enc(Player,p),null);}
    else if(k.includes('settings')||k.includes('gamesetting')){reply(s,rid,enc(Storage,{entries:[{key:'photon_app_id',value:PHOTON_APP_ID},{key:'photon_region',value:PHOTON_REGION},{key:'photon_version',value:PHOTON_VERSION},{key:'maintenance',value:'false'}]}),null);}
    else if(k.includes('storage')){const p=players.get(s._tok);reply(s,rid,enc(Storage,{entries:[{key:'gold',value:String(p?p.gold:99999)},{key:'silver',value:String(p?p.silver:99999)}]}),null);}
    else{console.log('[rpc] unknown',k,'-> OK');reply(s,rid,null,null);}
  }catch(e){console.error('[rpc] err',e.message);reply(s,rid,null,500);}
}

net.createServer(s=>{
  console.log('[net] connect',s.remoteAddress);
  let buf=Buffer.alloc(0);
  s.on('data',c=>{buf=Buffer.concat([buf,c]);while(buf.length>=4){const l=rI32(buf,0);if(buf.length<4+l)break;const m=buf.slice(4,4+l);buf=buf.slice(4+l);try{dispatch(s,RpcRequest.decode(m));}catch(e){console.error('[net] decode',e.message);}}});
  s.on('close',()=>console.log('[net] disc'));
  s.on('error',e=>console.error('[net] err',e.message));
}).listen(PORT,'0.0.0.0',()=>{
  console.log('Standoff 2 Private Server on port',PORT,'| AppID',PHOTON_APP_ID,'| Region',PHOTON_REGION);
});
