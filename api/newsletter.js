const {createHash, randomBytes, timingSafeEqual}=require('node:crypto');
const pathFor=email=>'subscribers/'+createHash('sha256').update(email).digest('hex')+'.json';
const validEmail=email=>typeof email==='string'&&email.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
const safeOrigin=req=>{const origin=req.headers.origin;if(!origin)return true;try{return new URL(origin).host===req.headers.host;}catch{return false;}};
const esc=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function page(title,body){return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>'+esc(title)+'</title></head><body style="margin:0;padding:32px;background:#15151a;color:#fff;font:16px Arial,sans-serif"><main style="max-width:570px;margin:60px auto"><p style="color:#ff995d;font-weight:bold">NEXT MOVE MEDIA</p><h1>'+esc(title)+'</h1>'+body+'<p><a style="color:#ff995d" href="/">Back to the site</a></p></main></body></html>'}
module.exports=async function(req,res){
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','no-referrer');
  const query=req.query||{};
  if(req.method==='GET'){
    if(query.action==='unsubscribe'){
      const id=String(query.id||'');const token=String(query.token||'');
      if(!/^[a-f0-9]{64}$/.test(id)||!/^[a-f0-9]{64}$/.test(token))return res.status(400).send(page('Invalid link','<p>This link is invalid.</p>'));
      return res.status(200).send(page('Leave the newsletter?', '<p>Confirm to remove your email from Next Move Media’s list.</p><form method="POST" action="/api/newsletter"><input type="hidden" name="action" value="unsubscribe"><input type="hidden" name="id" value="'+id+'"><input type="hidden" name="token" value="'+token+'"><button style="background:#f77735;color:#111;padding:14px;border:0;font-weight:bold;cursor:pointer">Unsubscribe</button></form>'));
    }
    return res.status(200).json({signupAvailable:Boolean(process.env.BLOB_READ_WRITE_TOKEN||process.env.BLOB_STORE_ID),deliveryActive:false});
  }
  if(req.method!=='POST'){res.setHeader('Allow','GET, POST');return res.status(405).json({error:'Method not allowed.'});}
  if(!safeOrigin(req))return res.status(403).json({error:'Invalid request origin.'});
  if(Number(req.headers['content-length']||0)>4000)return res.status(413).json({error:'Request too large.'});
  let body=req.body||{};if(typeof body==='string'){try{body=JSON.parse(body);}catch{body=Object.fromEntries(new URLSearchParams(body));}}
  try{
    const {put,get,del}=await import('@vercel/blob');
    if(body.action==='unsubscribe'){
      const id=String(body.id||'');const token=String(body.token||'');
      if(!/^[a-f0-9]{64}$/.test(id)||!/^[a-f0-9]{64}$/.test(token))return res.status(400).send(page('Invalid link','<p>This link is invalid.</p>'));
      const pathname='subscribers/'+id+'.json';const record=await get(pathname,{access:'private',useCache:false});
      if(record&&record.statusCode===200){const data=await new Response(record.stream).json();if(typeof data.unsubscribeToken==='string'&&data.unsubscribeToken.length===64&&timingSafeEqual(Buffer.from(data.unsubscribeToken),Buffer.from(token)))await del(record.blob.url);}
      return res.status(200).send(page('Request processed','<p>If the link was valid, you have been removed from the newsletter list.</p>'));
    }
    const email=typeof body.email==='string'?body.email.trim().toLowerCase():'';
    if(body.website)return res.status(200).json({ok:true});
    if(!validEmail(email)||body.consent!==true)return res.status(400).json({error:'Enter a valid email and agree to receive the brief.'});
    const pathname=pathFor(email);
    const existing=await get(pathname,{access:'private',useCache:false});
    if(!existing){
      const record={email,consentedAt:new Date().toISOString(),consentVersion:'daily-brief-v1',status:'pending_confirmation',unsubscribeToken:randomBytes(32).toString('hex')};
      try{await put(pathname,JSON.stringify(record),{access:'private',addRandomSuffix:false,allowOverwrite:false,contentType:'application/json'});}catch(err){const raced=await get(pathname,{access:'private',useCache:false});if(!raced)throw err;}
    }
    return res.status(200).json({ok:true});
  }catch(error){console.error('Newsletter storage request failed',error?.name||'Error');return res.status(503).json({error:'Signup is temporarily unavailable. Please try again later.'});}
};