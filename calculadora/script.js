const display=document.getElementById("display");
const expression=document.getElementById("expression");
const message=document.getElementById("message");
const screen=document.getElementById("screen");
const resultLabel=document.getElementById("resultLabel");
const burst=document.getElementById("burst");
let current="0",stored=null,operator=null,resetNext=false;

function shown(v){return String(v).replace(".",",")}
function animateDisplay(){
  display.classList.remove("pop");
  void display.offsetWidth;
  display.classList.add("pop");
}
function update(){
  display.textContent=shown(current);
  expression.textContent=stored!==null&&operator?`${shown(stored)} ${operator}`:"";
  animateDisplay();
}
function calc(a,b,op){
  if(op==="+")return a+b;
  if(op==="−")return a-b;
  if(op==="×")return a*b;
  if(op==="÷")return b===0?null:a/b;
  return b;
}
function tidy(n){return String(Math.round((n+Number.EPSILON)*1e10)/1e10)}
function input(v){
  if(resetNext){current=v===","?"0.":v;resetNext=false}
  else if(v===","){if(!current.includes("."))current+="."}
  else current=current==="0"?v:(current.length<15?current+v:current);
  resultLabel.textContent="Escriu l'operació";
  message.textContent="";
  update();
}
function setOp(op){
  const n=Number(current);
  if(stored!==null&&operator&&!resetNext){
    const r=calc(stored,n,operator);
    if(r===null){errorZero();return}
    stored=r;current=tidy(r);
  }else stored=n;
  operator=op;resetNext=true;
  resultLabel.textContent="Continua...";
  update();
}
function equals(){
  if(stored===null||!operator)return;
  const a=stored,b=Number(current),op=operator,r=calc(a,b,op);
  if(r===null){errorZero();return}
  expression.textContent=`${shown(a)} ${op} ${shown(b)} =`;
  current=tidy(r);stored=null;operator=null;resetNext=true;
  display.textContent=shown(current);
  resultLabel.textContent="RESULTAT";
  animateDisplay();
  screen.classList.remove("answer");void screen.offsetWidth;screen.classList.add("answer");
  celebrate();
  message.textContent="Molt bé! ✨";
}
function errorZero(){message.textContent="Ups! No podem dividir entre 0.";resultLabel.textContent="Torna-ho a provar"}
function clearAll(){
  current="0";stored=null;operator=null;resetNext=false;
  expression.textContent="";display.textContent="0";resultLabel.textContent="Preparats?";
  message.textContent="Pots clicar els botons o utilitzar el teclat.";animateDisplay();
}
function back(){
  if(resetNext)return;
  current=current.length>1?current.slice(0,-1):"0";
  if(current==="-")current="0";update();
}
function tapEffect(btn){
  btn.classList.remove("spark");void btn.offsetWidth;btn.classList.add("spark");
}
function celebrate(){
  if(window.matchMedia("(prefers-reduced-motion: reduce)").matches)return;
  burst.innerHTML="";
  const colors=["#e45b78","#17a6a6","#6e63d9","#edb83f","#58a7e8"];
  for(let i=0;i<18;i++){
    const c=document.createElement("i");
    c.className="confetti";
    c.style.left=(48+Math.random()*4)+"%";
    c.style.top="43%";
    c.style.background=colors[i%colors.length];
    c.style.setProperty("--x",(Math.random()*360-180)+"px");
    c.style.setProperty("--y",(Math.random()*260-170)+"px");
    c.style.setProperty("--r",(Math.random()*500-250)+"deg");
    burst.appendChild(c);
  }
  setTimeout(()=>burst.innerHTML="",850);
}
document.querySelectorAll(".key").forEach(btn=>{
  btn.addEventListener("click",()=>{
    tapEffect(btn);
    const a=btn.dataset.action,v=btn.dataset.value;
    if(a==="clear")clearAll();
    else if(a==="back")back();
    else if(a==="equals")equals();
    else if(["+","−","×","÷"].includes(v))setOp(v);
    else if(v)input(v);
  });
});
document.addEventListener("keydown",e=>{
  if(e.target.closest(".maduka-link, .challenge-jump, .challenges"))return;
  let selector=null;
  if(/^[0-9]$/.test(e.key)){input(e.key);selector=`[data-value="${e.key}"]`}
  else if(e.key==="."||e.key===","){input(",");selector='[data-value=","]'}
  else if(e.key==="+"){setOp("+");selector='[data-value="+"]'}
  else if(e.key==="-"){setOp("−");selector='[data-value="−"]'}
  else if(e.key==="*"){setOp("×");selector='[data-value="×"]'}
  else if(e.key==="/"){e.preventDefault();setOp("÷");selector='[data-value="÷"]'}
  else if(e.key==="Enter"||e.key==="="){e.preventDefault();equals();selector='[data-action="equals"]'}
  else if(e.key==="Backspace"){back();selector='[data-action="back"]'}
  else if(e.key==="Escape"){clearAll();selector='[data-action="clear"]'}
  if(selector){
    const btn=document.querySelector(selector);
    if(btn){btn.classList.add("pressed");tapEffect(btn);setTimeout(()=>btn.classList.remove("pressed"),120)}
  }
});
update();