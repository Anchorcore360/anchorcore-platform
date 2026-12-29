(()=>{'use strict';
 const academy=[
 ['home','Academy dashboard','compliance-dashboard.html','dashboard'],
 ['people','Manage people','manage-people.html','people'],
 ['companyMatrix','Company Matrix','training-matrix.html','matrix'],
 ['jobRoleMatrix','Job Role Matrix','compliance.html','matrix'],
 ['trainingNeeds','Training needs','training-needs.html','report'],
 ['renewals','Training renewals','training-needs.html','training'],
 ['messages','Academy inbox','academy-inbox.html','request'],
 ['announcements','Announcements','academy-announcements.html','request'],
 ['learning','Online learning','academy-online-learning.html','course'],
 ['evidence','Evidence review','requests-review.html','request'],
 ['requests','Training requests','requests-review.html','request'],
 ['bulkCapture','Bulk certificate upload','bulk-accreditation-upload.html','upload'],
 ['manageUsers','Manage users','manage-users.html','user'],
 ['search','Search RRTA','academy-search.html','search']
 ];
 const personal=[
 ['home','My dashboard','learner-portal.html','dashboard'],
 ['profile','My profile','learner-portal.html#profile','user'],
 ['accreditations','My qualifications','learner-portal.html#accreditations','award'],
 ['compliance','Training required','learner-portal.html#accreditations','compliance'],
 ['learning','My online learning','online-learning.html','course'],
 ['card','My digital card','learner-portal.html#qr','qr'],
 ['upload','Upload certificate','learner-portal.html#requests','upload'],
 ['evidence','Evidence reviews','learner-portal.html#requests','request'],
 ['requests','Training requests','learner-portal.html#requests','request'],
 ['messages','Send message to RRTA','my-messages.html','request'],
 ['announcements','Announcements','my-announcements.html','request'],
 ['trainingHistory','My training history','learner-portal.html#training','course'],
 ['search','Search RRTA','my-search.html','search']
 ];
 function entries(scope,manager=false,matrix=false,academyAccess=false){const list=scope==='academy'?[...academy]:[...personal];if(scope==='personal'&&manager)list.push(['team','Manage my team','staff-access.html#team','people']);if(scope==='personal'&&matrix)list.push(['companyMatrix','Company Matrix','staff-access.html#company','matrix'],['jobRoleMatrix','Job Role Matrix','staff-access.html#company-roles','matrix']);if(scope==='personal'&&academyAccess)list.push(['academy','Academy workspace','compliance-dashboard.html','dashboard']);return list.map(([id,title,href,icon])=>({id,title,href,icon}));}
 function migrate(ids,actions,api){return api.cleanIds((Array.isArray(ids)?ids:[]).map(id=>api.canonical(id)||actions.find(a=>'function:'+a.href===id)?.id).filter(Boolean));}
 window.RRTADashboardCatalog={entries,migrate};
})();