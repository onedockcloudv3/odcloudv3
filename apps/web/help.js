/* Help Center FAQ interactions. Kept in an external asset so the page's script-src 'self' CSP permits it. */
(() => {
  "use strict";

  const search = document.getElementById("help-search");
  const meta = document.getElementById("help-search-meta");
  const empty = document.getElementById("help-empty");
  const content = document.getElementById("help-faq-content");
  if (!search || !meta || !empty || !content) return;

  const categories = [...content.querySelectorAll(".help-category")];
  const groups = [...content.querySelectorAll(".help-group")];
  const faqs = [...content.querySelectorAll(".help-faq")];

  function setFaqOpen(faq, open) {
    const button = faq.querySelector(".help-question");
    const answer = faq.querySelector(".help-answer");
    if (!button || !answer) return;
    faq.dataset.open = String(open);
    button.setAttribute("aria-expanded", String(open));
    answer.hidden = !open;
    answer.style.display = open ? "block" : "none";
  }

  content.addEventListener("click", event => {
    const button = event.target.closest(".help-question");
    if (!button || !content.contains(button)) return;
    const faq = button.closest(".help-faq");
    if (!faq) return;
    const willOpen = button.getAttribute("aria-expanded") !== "true";
    if (willOpen) faqs.forEach(item => setFaqOpen(item, false));
    setFaqOpen(faq, willOpen);
  });

  function filterFaqs() {
    const term = search.value.trim().toLocaleLowerCase();
    let visibleCount = 0;
    categories.forEach(category => {
      const items = [...category.querySelectorAll(".help-faq")];
      let categoryCount = 0;
      items.forEach(faq => {
        const matches = !term || faq.textContent.toLocaleLowerCase().includes(term);
        faq.hidden = !matches;
        if (matches) {
          categoryCount++;
          visibleCount++;
        } else {
          setFaqOpen(faq, false);
        }
      });
      category.hidden = categoryCount === 0;
    });
    groups.forEach(group => {
      group.hidden = ![...group.querySelectorAll(".help-category")].some(category => !category.hidden);
    });
    empty.hidden = visibleCount !== 0;
    empty.style.display = visibleCount === 0 ? "block" : "none";
    meta.textContent = term
      ? visibleCount + " matching " + (visibleCount === 1 ? "answer" : "answers") + " found."
      : "Browse all help topics below.";
  }

  faqs.forEach(faq => setFaqOpen(faq, false));
  search.addEventListener("input", filterFaqs);
  search.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      search.value = "";
      filterFaqs();
      search.blur();
    }
  });
})();

const ticketStatus=document.querySelector("#ticket-status");
const ticketList=document.querySelector("#ticket-list");
const ticketThread=document.querySelector("#ticket-thread");
async function support(path,body){const response=await fetch(path,{method:body?"POST":"GET",headers:body?{"Content-Type":"application/json"}:undefined,body:body?JSON.stringify(body):undefined});const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.error||"Support request failed.");return data;}
function ticketItem(ticket){const li=document.createElement("li");const button=document.createElement("button");button.type="button";button.textContent=`${ticket.subject} · ${ticket.category||""} · ${ticket.status}`;button.onclick=()=>void openTicket(ticket.id);li.append(button);return li;}
async function loadTickets(){try{const data=await support("/api/support/tickets");ticketList.replaceChildren(...(data.tickets.length?data.tickets.map(ticketItem):[Object.assign(document.createElement("li"),{textContent:"No tickets yet."})]));}catch(error){ticketStatus.textContent=error.message;}}
async function openTicket(id){const data=await support("/api/support/tickets/"+id);ticketThread.hidden=false;ticketThread.replaceChildren();const title=document.createElement("h4");title.textContent=data.ticket.subject;ticketThread.append(title);for(const reply of data.replies){const p=document.createElement("p");p.textContent=`${reply.staff?"Support":"You"}: ${reply.body}`;ticketThread.append(p);}const form=document.createElement("form");const input=document.createElement("textarea");input.required=true;input.maxLength=4000;input.placeholder="Write a reply";const send=document.createElement("button");send.type="submit";send.textContent="Reply";form.append(input,send);form.onsubmit=async event=>{event.preventDefault();await support(`/api/support/tickets/${id}/reply`,{message:input.value});await openTicket(id);await loadTickets();};ticketThread.append(form);}
document.querySelector("#ticket-form")?.addEventListener("submit",async event=>{event.preventDefault();const form=event.currentTarget;try{await support("/api/support/tickets",{name:form.name.value,email:form.email.value,subject:form.subject.value,category:form.category.value,app:form.app.value,priority:form.priority.value,reference:form.reference.value,contact:form.contact.value,message:form.message.value});form.reset();ticketStatus.textContent="Ticket opened.";await loadTickets();}catch(error){ticketStatus.textContent=error.message;}});
void loadTickets();
