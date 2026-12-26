fetch("/api/account/session",{cache:"no-store"}).then(r=>r.ok?r.json():null).then(data=>{if(data?.user)location.replace("/home");}).catch(()=>{});
