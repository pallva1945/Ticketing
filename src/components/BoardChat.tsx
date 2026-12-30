import React,{useEffect,useRef,useState} from 'react';
import {Send} from 'lucide-react';
import {boardSections,validBoardPlan,type BoardPlan} from '../utils/boardPlan';
import {useLanguage} from '../contexts/LanguageContext';

interface Props {plan:BoardPlan;months:string[];finance:boolean;apply:(plan:BoardPlan)=>void;busy:boolean;setBusy:(busy:boolean)=>void}
export function BoardChat({plan,months,finance,apply,busy,setBusy}:Props){
  const {language}=useLanguage();
  const l=(en:string,it:string)=>language==='it'?it:en;
  const [messages,setMessages]=useState<string[]>([]);
  const [draft,setDraft]=useState('');
  const [error,setError]=useState('');
  const log=useRef<HTMLDivElement>(null);
  const request=useRef<AbortController|null>(null);
  useEffect(()=>()=>request.current?.abort(),[]);
  useEffect(()=>{if(log.current)log.current.scrollTop=log.current.scrollHeight;},[messages]);
  async function submit(e:React.FormEvent){
    e.preventDefault();const message=draft.trim();if(!message||busy)return;
    const controller=new AbortController();request.current=controller;setBusy(true);setError('');
    try{
      const res=await fetch('/api/ai/board-layout',{method:'POST',credentials:'include',signal:controller.signal,headers:{'Content-Type':'application/json'},body:JSON.stringify({message,plan,months,finance,history:messages.slice(-6)})});
      if(res.status===503){setError(l('Claude is not connected. Standard reports are available.','Claude non è collegato. Puoi usare Standard.'));return;}
      if(res.status===403||res.status===401){setError(l('You do not have chat access.','Non hai accesso alla chat.'));return;}
      if(!res.ok)throw new Error();
      const data=await res.json();if(!validBoardPlan(data.plan,months,finance))throw new Error();
      setMessages([...messages,message,data.reply]);setDraft('');apply(data.plan);
    }catch{if(!controller.signal.aborted)setError(l('No changes applied. Try again shortly.','Nessuna modifica. Riprova tra poco.'));}
    finally{if(!controller.signal.aborted)setBusy(false);}
  }
  return <section className="space-y-3 text-sm dark:text-gray-100">
    <div><b>Claude</b><p className="mt-1 text-xs text-gray-500">{l('Choose the period, cover areas and page order. Only your instructions and layout go to Claude. Do not enter sensitive data.','Scegli periodo, aree in copertina e ordine delle pagine. Claude riceve solo istruzioni e struttura. Non inserire dati sensibili.')}</p></div>
    {!messages.length&&<div className="flex flex-wrap gap-2">{[l('One-page YTD summary','Sintesi YTD in una pagina'),l('Only GameDay and Merchandising','Solo GameDay e Merchandising')].map(text=><button key={text} onClick={()=>setDraft(text)} className="border rounded-full px-3 py-1.5 text-xs dark:border-gray-600">{text}</button>)}</div>}
    <div role="log" ref={log} className="max-h-44 overflow-auto space-y-2">{messages.map((m,i)=><p key={i} className={'rounded-xl p-2.5 break-words '+(i%2?'mr-6 bg-gray-100 dark:bg-gray-800':'ml-6 bg-slate-800 text-white')}>{m}</p>)}</div>
    <form onSubmit={submit} className="flex items-center border rounded-xl p-2 focus-within:border-red-500 dark:border-gray-600">
      <input aria-label="Claude" value={draft} disabled={busy} maxLength={1200} placeholder={l('Describe your report…','Descrivi il report…')} onChange={e=>setDraft(e.target.value)} className="min-w-0 flex-1 bg-transparent px-1 outline-none"/>
      <button disabled={busy||!draft.trim()} aria-label={l('Send','Invia')} className="bg-red-600 text-white rounded-lg p-2 disabled:opacity-40"><Send size={16}/></button>
    </form>
    {busy&&<p role="status">Claude…</p>}{error&&<p role="alert" className="text-red-600">{error}</p>}
    <div className="rounded-xl border p-3 space-y-1 text-xs dark:border-gray-600"><b>{l('Report outline','Struttura report')} · {plan.period.toUpperCase()}</b>
      <p>{l('Cover','Copertina')}: {[...plan.areas,...(plan.financeSummary?['Finance']:[])].join(' · ')||l('Contents','Indice')}</p>
      {plan.sections.map((s,i)=><p key={s}>{i+1}. {boardSections[s]}{s==='bops'?l(' · preview only',' · solo anteprima'):''}</p>)}
    </div>
  </section>;
}
