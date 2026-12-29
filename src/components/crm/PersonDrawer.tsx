import {AccountDetails,Attributes,PurchaseDetails,ShopHistory} from '../ShopDetails';
import { SponsorBadges } from './sourceUi';
import React, { useEffect, useState } from 'react';
import { X, Loader2, Mail, Phone, MapPin, Cake, AlertTriangle } from 'lucide-react';
import { useLanguage } from '../../contexts/LanguageContext';
import { crmGet, formatDay, formatEuroCents, type CRMProfile } from './api';
import { SourceBadge, sourceColor } from './sourceUi';

const KIND_LABEL: Record<string, string> = {
  hospitality_paid:'Hospitality pass', hospitality_used:'Hospitality used',
  ticket_bought: 'Ticket bought', ticket_used: 'Ticket used', merch_order: 'Shop order', membership: 'Membership', membership_paid: 'Paid a membership',
};

export const PersonDrawer: React.FC<{ id: string; onClose: () => void; sourceLabel: (id: string) => string }> = ({ id, onClose, sourceLabel }) => {
  const { t, language } = useLanguage();
  const it=language==='it';
  const [profile, setProfile] = useState<CRMProfile | null>(null);
  const [error, setError] = useState('');
  const [shown, setShown] = useState(50);

  useEffect(() => {
    let cancelled = false;
    setProfile(null); setError(''); setShown(50);
    crmGet<CRMProfile>(`/api/crm/unified/person/${encodeURIComponent(id)}`)
      .then(p => { if (!cancelled) setProfile(p); })
      .catch(e => { if (!cancelled) setError(e?.status === 404 ? t('This person is not in the sources you can see.') : t('The customer database is unavailable right now. Please retry in a minute.')); });
    return () => { cancelled = true; };
  }, [id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const p = profile?.person;
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40" onClick={onClose}>
      <aside role="dialog" aria-modal="true" className="h-full w-full max-w-2xl overflow-y-auto bg-white dark:bg-gray-950 shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-gray-100 dark:border-gray-800 bg-white/95 dark:bg-gray-950/95 backdrop-blur px-6 py-4">
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-gray-900 dark:text-white truncate">{p?.name ?? '…'}</h2>
            <SponsorBadges relations={p?.sponsors}/>
            {p && <div className="flex flex-wrap gap-1 mt-1">
              {p.sources.map(s => <SourceBadge key={s} id={s} label={sourceLabel(s)} />)}
              {p.type === 'company' && <span className="text-[11px] rounded-full bg-gray-100 dark:bg-gray-800 px-2 py-0.5 text-gray-600 dark:text-gray-300">{t('Company')}</span>}
            </div>}
          </div>
          <button onClick={onClose} aria-label={t('Close')} className="p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800"><X size={18} /></button>
        </div>

        {error && <div role="alert" className="m-6 rounded-xl border border-amber-200 bg-amber-50 dark:bg-amber-900/20 dark:border-amber-800 p-4 text-sm text-amber-800 dark:text-amber-300">{error}</div>}
        {!profile && !error && <div className="flex items-center justify-center gap-2 py-24 text-sm text-gray-500"><Loader2 size={16} className="animate-spin" /> {t('Loading...')}</div>}

        {profile && p && (
          <div className="p-6 space-y-6">
            {p.flags.length > 0 && <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 dark:bg-amber-900/20 dark:border-amber-800 p-3 text-xs text-amber-800 dark:text-amber-300">
              <AlertTriangle size={14} className="mt-0.5 shrink-0" />
              <span>{p.flags.includes('shared_email') ? t('This email is used by more than one name; records were linked by email and name.') : t('Linked with lower confidence (name and date of birth or phone only).')}</span>
            </div>}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <Kpi label={t('Total spend')} value={formatEuroCents(p.totalSpend)} strong />
              <Kpi label={t('Ticketing')} value={formatEuroCents(p.ticketingSpend)} />
              <Kpi label={t('Merchandising')} value={formatEuroCents(p.merchSpend)} />
              {p.sources.includes('hospitality') && <Kpi label="Hospitality" value={formatEuroCents(p.hospitalitySpend)} />}
              <Kpi label={t('Membership')} value={formatEuroCents(p.membershipSpend)} />
            </div>

            <section className="space-y-1.5 text-sm text-gray-700 dark:text-gray-200">
              {profile.details.emails.map(e => <p key={e} className="flex items-center gap-2"><Mail size={14} className="text-gray-400" />{e}</p>)}
              {profile.details.addresses?.map(address=><p key={address} className="flex items-center gap-2"><MapPin size={14}/>{address}</p>)}
              {profile.details.phones.map(ph => <p key={ph} className="flex items-center gap-2"><Phone size={14} className="text-gray-400" />{ph}</p>)}
              {(profile.details.city || profile.details.province) && <p className="flex items-center gap-2"><MapPin size={14} className="text-gray-400" />{[profile.details.city, profile.details.province].filter(Boolean).join(' · ')}</p>}
              {profile.details.dob && <p className="flex items-center gap-2"><Cake size={14} className="text-gray-400" />{formatDay(profile.details.dob)}{p.age !== null ? ` · ${p.age} ${t('years')}` : ''}</p>}
              {profile.details.marketingConsent !== null && <p className="text-xs text-gray-500 dark:text-gray-400">{t('Marketing consent')}: {profile.details.marketingConsent ? t('Yes') : t('No')}</p>}
              {profile.details.names.length > 1 && <p className="text-xs text-gray-500 dark:text-gray-400">{t('Also recorded as')}: {profile.details.names.filter(n => n.toLowerCase() !== p.name.toLowerCase()).join(', ')}</p>}
            </section>

            {profile.details.shopAccounts?.map(account=><AccountDetails key={account.customerId} account={account} it={it}/>)}
            <ShopHistory visits={profile.timeline} it={it}/>
            <section>
              <h3 className="text-sm font-semibold text-gray-800 dark:text-gray-100 mb-2">{t('By source')}</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {profile.perSource.map(s => (
                  <div key={s.source} className="rounded-lg border p-3" style={{ borderColor: `${sourceColor(s.source)}55` }}>
                    <div className="flex items-center justify-between mb-1"><SourceBadge id={s.source} label={sourceLabel(s.source)} small /><span className="text-[11px] text-gray-500">{s.seasons.join(', ')}</span></div>
                    {s.source === 'ticketing' && <p className="text-xs text-gray-600 dark:text-gray-300">{formatEuroCents(s.ticketingSpend)} · {s.ticketsBought} {t('tickets bought')} · {s.ticketsUsed} {t('tickets used')}</p>}
                    {s.source === 'merchandising' && <p className="text-xs text-gray-600 dark:text-gray-300">{formatEuroCents(s.merchSpend)} · {s.merchOrders} {t('orders')}</p>}
                    {s.source === 'hospitality' && <p className="text-xs">{t('Total spend')}: {formatEuroCents(s.hospitalitySpend)}</p>}
                    {s.source === 'schoolCup' && <p className="text-xs">{p.school || '—'}</p>}
                    {s.source === 'membership' && <p className="text-xs text-gray-600 dark:text-gray-300">{formatEuroCents(s.membershipSpend)}{s.membership ? ` · ${s.membership.package} (${s.membership.status})${s.membership.tier ? ` · ${s.membership.tier}` : ''}` : ''}</p>}
                    <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-1">{t('Roles')}: {s.roles.map(r => t(r)).join(', ')} · {formatDay(s.firstSeen)} → {formatDay(s.lastActivity)}</p>
                  </div>
                ))}
              </div>
            </section>

            <section>
              <h3 className="text-sm font-semibold text-gray-800 dark:text-gray-100 mb-2">{t('Timeline')} ({profile.timeline.length})</h3>
              <ol className="space-y-2">
                {profile.timeline.slice(0, shown).map((e, i) => (
                  <li key={i} className="flex gap-3 rounded-lg bg-gray-50 dark:bg-gray-900 p-3">
                    <span className="mt-1 h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: sourceColor(e.source) }} />
                    <div className="min-w-0 flex-1">
                      <div className="flex justify-between gap-2 text-xs">
                        <span className="font-medium text-gray-800 dark:text-gray-100">{t(KIND_LABEL[e.kind] ?? e.kind)} · {e.category}</span>
                        <span className="text-gray-500 dark:text-gray-400 whitespace-nowrap">{formatDay(e.date)}</span>
                      </div>
                      <p className="text-xs text-gray-600 dark:text-gray-300 break-words">{e.description}{e.quantity > 1 ? ` × ${e.quantity}` : ''}{e.passValue!=null ? ` · ${t('Pass value')}: ${formatEuroCents(e.passValue)}` : e.amountNet ? ` · ${formatEuroCents(e.amountNet)}` : ''}</p>
                      {e.shop && <details className="text-xs text-gray-600 dark:text-gray-300 mt-1"><summary className="cursor-pointer font-medium break-words">{e.items?.join(', ') || (it?'Dettagli acquisto':'Purchase details')}</summary>
                        <PurchaseDetails purchase={e.shop.purchase} it={it}/>
                        {e.shop.products.map((item,index)=><div className="mt-2 break-words" key={index}>{item.quantity} × {item.title}<Attributes attributes={item.attributes} it={it}/></div>)}
                      </details>}
                      {!e.shop && e.items && e.items.length > 0 && <p className="text-[11px] text-gray-500 dark:text-gray-400 truncate">{e.items.join(', ')}</p>}
                    </div>
                  </li>
                ))}
              </ol>
              {profile.timeline.length > shown && <button onClick={() => setShown(s => s + 100)} className="mt-3 text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline">{t('Load More')}</button>}
            </section>
          </div>
        )}
      </aside>
    </div>
  );
};

const Kpi: React.FC<{ label: string; value: string; strong?: boolean }> = ({ label, value, strong }) => (
  <div className={`rounded-lg p-3 ${strong ? 'bg-teal-50 dark:bg-teal-900/30' : 'bg-gray-50 dark:bg-gray-900'}`}>
    <p className="text-[11px] text-gray-500 dark:text-gray-400">{label}</p>
    <p className={`text-sm font-bold ${strong ? 'text-teal-700 dark:text-teal-300' : 'text-gray-800 dark:text-gray-100'}`}>{value}</p>
  </div>
);
