const fs=require('node:fs');
const line=fs.readFileSync('.env.local','utf8').split(/\r?\n/).find(x=>x.startsWith('LOCAL_MCP_BEARER='));
if(!line)throw Error('No local MCP credential configured');
const token=line.slice('LOCAL_MCP_BEARER='.length), url='http://localhost:5678/mcp/clinicdesk-local-readonly';
const base={'Content-Type':'application/json','Accept':'application/json, text/event-stream'};
const auth={...base,Authorization:'Bearer '+token};
const init={jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-03-26',capabilities:{},clientInfo:{name:'clinicdesk-smoke-local',version:'1.0.0'}}};
function req(body,headers){return fetch(url,{method:'POST',headers,body:JSON.stringify(body),signal:AbortSignal.timeout(18000)});}
async function payload(r,id){
 if(!r.ok)throw Error('MCP HTTP '+r.status);
 if(r.headers.get('content-type')?.includes('application/json'))return r.json();
 const reader=r.body.getReader(), decoder=new TextDecoder();let buf='';
 try{while(true){const {value,done}=await reader.read();if(done)break;buf+=decoder.decode(value,{stream:true});
  const lines=buf.split('\n');buf=lines.pop();
  for(const s of lines){if(!s.startsWith('data:'))continue;try{const j=JSON.parse(s.slice(5).trim());if(j.id===id)return j;}catch{}}
 }}finally{await reader.cancel().catch(()=>{});}
 throw Error('MCP response not found');
}
(async()=>{
 for(let i=0;i<18;i++){try{const p=await fetch('http://localhost:5678/healthz',{signal:AbortSignal.timeout(2500)});if(p.ok)break;}catch{} await new Promise(r=>setTimeout(r,4500));}
 const unauthorized=await req(init,base);
 if(![401,403].includes(unauthorized.status))throw Error('Expected unauthorized MCP request rejection; got '+unauthorized.status);
 console.log('MCP unauthenticated request rejected');
 const first=await req(init,auth);const sid=first.headers.get('mcp-session-id');
 const hello=await payload(first,1);if(!hello.result?.protocolVersion)throw Error('MCP initialization failed');
 const headers={...auth,'MCP-Protocol-Version':hello.result.protocolVersion};if(sid)headers['Mcp-Session-Id']=sid;
 const note=await req({jsonrpc:'2.0',method:'notifications/initialized'},headers);
 if(!note.ok)throw Error('Init notification failed: '+note.status);
 if(note.body)await note.body.cancel().catch(()=>{});
 const list=await payload(await req({jsonrpc:'2.0',id:2,method:'tools/list',params:{}},headers),2);
 const tools=list.result?.tools||[];const expect=['get_clinic_info','list_doctors','get_availability'];
 if(tools.length!==3||expect.some(k=>!tools.some(t=>t.name===k)))throw Error('MCP returned an unexpected tool list: '+tools.map(x=>x.name).join(', '));
 const doctors=await payload(await req({jsonrpc:'2.0',id:3,method:'tools/call',params:{name:'list_doctors',arguments:{}}},headers),3);
 const raw=JSON.stringify(doctors.result||{});if(doctors.error||doctors.result?.isError||!raw.includes('doctors')||!raw.includes('Aamir'))throw Error('MCP did not return the demo doctors');
 console.log('MCP authenticated tool list and live doctors call passed; no write tools exposed');
})().catch(e=>{console.error(e.message);process.exitCode=1;});
