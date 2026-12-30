(function(){
const I={search:'<svg viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg>',dashboard:'<svg viewBox="0 0 24 24"><path d="M3 13h7V3H3zM14 21h7V11h-7zM3 21h7v-4H3zM14 7h7V3h-7z"/></svg>',people:'<svg viewBox="0 0 24 24"><circle cx="8" cy="8" r="3"/><circle cx="17" cy="9" r="2.5"/><path d="M2 21a6 6 0 0 1 12 0M13 21a5 5 0 0 1 9 0"/></svg>',user:'<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>',company:'<svg viewBox="0 0 24 24"><path d="M3 21h18M5 21V7l7-4 7 4v14"/></svg>',training:'<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 10h18"/></svg>',compliance:'<svg viewBox="0 0 24 24"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>',matrix:'<svg viewBox="0 0 24 24"><path d="M4 4h16v16H4zM4 10h16M10 4v16"/></svg>',request:'<svg viewBox="0 0 24 24"><path d="M4 4h16v14H7l-3 3z"/><path d="M8 9h8M8 13h5"/></svg>',qr:'<svg viewBox="0 0 24 24"><path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM15 15h1M19 15h1M15 19h5"/></svg>',booking:'<svg viewBox="0 0 24 24"><path d="M6 2h9l3 3v17H6z"/><path d="M9 10h6M9 14h6M9 18h4"/></svg>',assess:'<svg viewBox="0 0 24 24"><path d="M9 11l2 2 4-4"/><circle cx="12" cy="12" r="9"/></svg>',award:'<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="5"/><path d="M9 13l-2 8 5-3 5 3-2-8"/></svg>',report:'<svg viewBox="0 0 24 24"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',finance:'<svg viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16"/><path d="M7 4v16M17 4v16"/></svg>',course:'<svg viewBox="0 0 24 24"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>',upload:'<svg viewBox="0 0 24 24"><path d="M12 16V4M7 9l5-5 5 5"/><path d="M5 14v6h14v-6"/></svg>'};
const icon=n=>`<span class="portal-nav-icon">${I[n]||I.course}</span>`;
const academyMenu=[
{type:'link',label:'Dashboard',icon:'dashboard',href:'compliance-dashboard.html'},
{type:'link',label:'Search RRTA',icon:'search',href:'academy-search.html'},
{type:'link',label:'Academy inbox',icon:'request',href:'academy-inbox.html'},
{type:'link',label:'Announcements',icon:'request',href:'academy-announcements.html'},
{type:'group',label:'People',icon:'people',items:[['Active People','people','manage-people.html'],['New Starters · 16 Weeks','people','manage-people.html?status=new'],['Inactive People','people','manage-people.html?status=inactive'],['Archived History','people','archived-people.html'],['Companies','company','manage-companies.html'],['Teams & Managers','people','compliance-teams.html']]},
{type:'group',label:'Operational Compliance',icon:'matrix',items:[['RRT Employee Matrix','matrix','training-matrix.html'],['Subcontractor Matrix','matrix','training-matrix.html?view=subcontractor'],['Job Role / Contract Matrix','matrix','compliance.html'],['Training Needs','report','training-needs.html'],['Reviews & Requests','request','requests-review.html'],['Bulk Certificate Upload','upload','bulk-accreditation-upload.html'],['Cards & QR','qr','employee-card-preview.html']]},
{type:'group',label:'Learning Management',icon:'course',items:[['LMS Dashboard','dashboard','academy-online-learning.html'],['Course Library','course','academy-online-learning.html?view=library'],['Assign Learning','people','academy-online-learning.html?view=assign'],['Learner Matrix','matrix','learning-matrix.html'],['Learning Needs','report','learning-matrix.html?view=needs'],['Learning Groups','people','learning-matrix.html?view=groups'],['Learning Requirements Matrix','matrix','learning-matrix.html?view=requirements'],['Certificates','award','academy-online-learning.html?view=certificates'],['LMS Reports','report','academy-online-learning.html?view=reports'],['LMS Settings','course','learning-matrix.html?view=catalogue']]},
{type:'link',label:'Academy Online Development',icon:'course',href:'academy-online-development.html'},
{type:'link',label:'Reports',icon:'report',href:'reports.html'},
{type:'group',label:'Settings',icon:'user',items:[['Manage Users','user','manage-users.html'],['Staffology','upload','staffology.html'],['Integrations','course','integrations.html'],['Bulk Staff Upload','upload','bulk-people-upload.html'],['Library','course','library.html']]}
];
const learnerMenu=[
{type:'link',label:'My Dashboard',icon:'dashboard',href:'learner-portal.html'},
{type:'link',label:'Search RRTA',icon:'search',href:'my-search.html'},
{type:'link',label:'My Profile',icon:'user',href:'learner-portal.html#profile'},
{type:'link',label:'Send message to RRTA',icon:'request',href:'my-messages.html'},
{type:'link',label:'Announcements',icon:'request',href:'my-announcements.html'},
{type:'link',label:'My Qualifications & Certificates',icon:'award',href:'learner-portal.html#accreditations'},
{type:'link',label:'My Online Learning',icon:'course',href:'online-learning.html'},
{type:'link',label:'Submit Evidence / Requests',icon:'request',href:'learner-portal.html#requests'},
{type:'link',label:'My QR Card',icon:'qr',href:'learner-portal.html#qr'}
];
window.RRTAPlatformNavigation={icons:I,icon,menus:{academy:academyMenu,learner:learnerMenu}};

if((location.pathname.split('/').pop()||'').toLowerCase()==='add-person.html'){const s=document.createElement('script');s.src='add-person-duplicate-guard.js';document.head.appendChild(s)}
})();