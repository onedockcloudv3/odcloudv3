const form=document.getElementById("contact-form");
const status=document.getElementById("contact-status");
if(form&&status){
  form.addEventListener("submit",async event=>{
    event.preventDefault();
    const button=form.querySelector("button[type=submit]");
    const data=Object.fromEntries(new FormData(form).entries());
    button.disabled=true;
    status.textContent="Sending your message…";
    try{
      const response=await fetch("/api/contact",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data),credentials:"same-origin"});
      const result=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(result.error||"Your message could not be sent. Please try again.");
      form.reset();
      status.textContent="Thanks — your message has been sent to OneDock Support.";
    }catch(error){
      status.textContent=error instanceof Error?error.message:"Your message could not be sent. Please try again.";
    }finally{button.disabled=false;}
  });
}