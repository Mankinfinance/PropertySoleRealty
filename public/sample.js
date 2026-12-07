/* Sample portfolio for Sole Real Estate (South West Sydney). Dates are offsets from today so the demo always looks live. */
(function (root) {
  function make(T) {
    const d = n => { const [y, m, dd] = T.split('-').map(Number); const x = new Date(y, m - 1, dd + n); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
    const md = n => d(n).slice(5);
    const contacts = [
      { id: 'c1', name: 'Priya Sharma', type: 'Owner', phone: '0412 555 101', email: 'priya.sharma@example.com', suburb: 'Oran Park', tags: ['investor', '2 properties'], lastTouch: d(-6) },
      { id: 'c2', name: 'Tony Haddad', type: 'Owner', phone: '0413 555 102', email: 'tony.haddad@example.com', suburb: 'Campbelltown', tags: ['investor'], lastTouch: d(-20) },
      { id: 'c3', name: 'Grace Okafor', type: 'Owner', phone: '0414 555 103', email: 'grace.okafor@example.com', suburb: 'Gregory Hills', tags: ['may sell'], lastTouch: d(-11) },
      { id: 'c4', name: 'Mark and Lisa Nguyen', type: 'Owner', phone: '0415 555 104', email: 'nguyen.family@example.com', suburb: 'Ingleburn', tags: [], lastTouch: d(-95) },
      { id: 'c5', name: 'Daniel Costa', type: 'Owner', phone: '0416 555 105', email: 'daniel.costa@example.com', suburb: 'Casula', tags: ['investor', '2 properties'], lastTouch: d(-30) },
      { id: 'c6', name: 'Jake Morrison', type: 'Tenant', phone: '0421 555 201', email: 'jake.morrison@example.com', suburb: 'Oran Park', tags: [], lastTouch: d(-9) },
      { id: 'c7', name: 'Aisha Rahman', type: 'Tenant', phone: '0422 555 202', email: 'aisha.rahman@example.com', suburb: 'Liverpool', tags: [], lastTouch: d(-40), birthday: '1994-' + md(0) },
      { id: 'c8', name: 'Ben and Chloe Taylor', type: 'Tenant', phone: '0423 555 203', email: 'taylors@example.com', suburb: 'Campbelltown', tags: ['great tenants'], lastTouch: d(-25) },
      { id: 'c9', name: 'Sione Fifita', type: 'Tenant', phone: '0424 555 204', email: 'sione.fifita@example.com', suburb: 'Gregory Hills', tags: ['vacating'], lastTouch: d(-3) },
      { id: 'c10', name: 'Emma Walsh', type: 'Tenant', phone: '0425 555 205', email: 'emma.walsh@example.com', suburb: 'Edmondson Park', tags: ['new lease'], lastTouch: d(-4) },
      { id: 'c11', name: 'Ravi Patel', type: 'Tenant', phone: '0426 555 206', email: 'ravi.patel@example.com', suburb: 'Casula', tags: [], lastTouch: d(-50) },
      { id: 'c12', name: 'Sam Kovac', type: 'Lead', phone: '0431 555 301', email: 'sam.kovac@example.com', suburb: 'Oran Park', tags: ['unhappy with current agent'], lastTouch: d(-2) },
      { id: 'c13', name: 'Fatima Ali', type: 'Lead', phone: '0432 555 302', email: 'fatima.ali@example.com', suburb: 'Leppington', tags: ['new build'], lastTouch: d(-5) },
      { id: 'c14', name: 'Nathan Lee', type: 'Lead', phone: '0433 555 303', email: 'nathan.lee@example.com', suburb: 'Minto', tags: ['investor'], lastTouch: d(-10) },
      { id: 'c15', name: 'Hayden Brooks', type: 'Vendor', phone: '0434 555 304', email: 'hayden.brooks@example.com', suburb: 'Narellan', tags: ['upsizing'], lastTouch: d(-3) },
      { id: 'c16', name: 'Kim Tran', type: 'Vendor', phone: '0435 555 305', email: 'kim.tran@example.com', suburb: 'Camden', tags: [], lastTouch: d(-4) },
      { id: 'c17', name: 'Jenny and Paul Rossi', type: 'Past client', phone: '0436 555 306', email: 'rossi.family@example.com', suburb: 'Camden', tags: ['sold with us'], lastTouch: d(-92) },
      { id: 'c18', name: 'Mei Lin', type: 'Applicant', phone: '0441 555 401', email: 'mei.lin@example.com', suburb: 'Ingleburn', tags: [], lastTouch: d(-1) },
      { id: 'c19', name: 'Josh Carter', type: 'Applicant', phone: '0442 555 402', email: 'josh.carter@example.com', suburb: 'Macquarie Fields', tags: [], lastTouch: d(-2) },
      { id: 'c20', name: 'Leah Wong', type: 'Applicant', phone: '0443 555 403', email: 'leah.wong@example.com', suburb: 'Minto', tags: [], lastTouch: d(0) },
      { id: 'c21', name: 'Macarthur Plumbing Co', type: 'Tradie', phone: '0451 555 501', email: 'jobs@macplumbing.example.com', suburb: 'Narellan', tags: ['plumber'], lastTouch: d(-3) },
      { id: 'c22', name: 'Spark Right Electrical', type: 'Tradie', phone: '0452 555 502', email: 'office@sparkright.example.com', suburb: 'Campbelltown', tags: ['electrician', 'smoke alarms'], lastTouch: d(-9) },
      { id: 'c23', name: 'Olivia Brown', type: 'Owner', phone: '0417 555 106', email: 'olivia.brown@example.com', suburb: 'Leppington', tags: ['new landlord'], lastTouch: d(-1) }
    ];
    const props = [
      { id: 'p1', addr: '14 Banksia St', suburb: 'Oran Park', beds: 4, baths: 2, cars: 2, owner: 'c1', tenant: 'c6', rent: 720, status: 'Leased', leaseStart: d(-303), leaseEnd: d(62), paidTo: d(-9), nextInsp: d(10), lastIncrease: d(-303), smokeDue: d(35), insDue: d(25), bondLodged: true, vacating: '', vacantSince: '', fee: 6.5 },
      { id: 'p2', addr: '7/22 Moore St', suburb: 'Liverpool', beds: 2, baths: 1, cars: 1, owner: 'c1', tenant: 'c7', rent: 480, status: 'Leased', leaseStart: d(-215), leaseEnd: d(150), paidTo: d(5), nextInsp: d(40), lastIncrease: d(-302), smokeDue: d(140), insDue: d(200), bondLodged: true, vacating: '', vacantSince: '', fee: 7 },
      { id: 'p3', addr: '3 Wattle Cres', suburb: 'Campbelltown', beds: 3, baths: 1, cars: 1, owner: 'c2', tenant: 'c8', rent: 560, status: 'Leased', leaseStart: d(-277), leaseEnd: d(88), paidTo: d(3), nextInsp: d(70), lastIncrease: d(-277), smokeDue: d(95), insDue: d(60), bondLodged: true, vacating: '', vacantSince: '', fee: 6.5 },
      { id: 'p4', addr: '41 Kavanagh Ave', suburb: 'Gregory Hills', beds: 4, baths: 2, cars: 2, owner: 'c3', tenant: 'c9', rent: 750, status: 'Leased', leaseStart: d(-400), leaseEnd: d(45), paidTo: d(-4), nextInsp: d(90), lastIncrease: d(-200), smokeDue: d(180), insDue: d(110), bondLodged: true, vacating: d(18), vacantSince: '', fee: 6 },
      { id: 'p5', addr: '9 Lantana Ave', suburb: 'Ingleburn', beds: 3, baths: 2, cars: 1, owner: 'c4', tenant: '', rent: 590, status: 'Vacant', leaseStart: '', leaseEnd: '', paidTo: '', nextInsp: '', lastIncrease: d(-500), smokeDue: d(30), insDue: d(75), bondLodged: false, vacating: '', vacantSince: d(-15), fee: 7, availableFrom: d(3), opens: [d(2) + 'T10:00', d(5) + 'T11:30'] },
      { id: 'p6', addr: '18 Faulkner Way', suburb: 'Edmondson Park', beds: 4, baths: 2, cars: 2, owner: 'c5', tenant: 'c10', rent: 780, status: 'Leased', leaseStart: d(-4), leaseEnd: d(361), paidTo: d(10), nextInsp: d(85), lastIncrease: d(-4), smokeDue: d(300), insDue: d(150), bondLodged: false, vacating: '', vacantSince: '', fee: 6.5 },
      { id: 'p7', addr: '2/5 Rose St', suburb: 'Casula', beds: 2, baths: 1, cars: 1, owner: 'c5', tenant: 'c11', rent: 470, status: 'Leased', leaseStart: d(-165), leaseEnd: d(200), paidTo: d(1), nextInsp: d(13), lastIncrease: d(-165), smokeDue: d(12), insDue: d(90), bondLodged: true, vacating: '', vacantSince: '', fee: 7 },
      { id: 'p8', addr: '27 Cattai Rd', suburb: 'Leppington', beds: 4, baths: 2, cars: 2, owner: 'c23', tenant: '', rent: 740, status: 'Onboarding', leaseStart: '', leaseEnd: '', paidTo: '', nextInsp: '', lastIncrease: '', smokeDue: d(5), insDue: '', bondLodged: false, vacating: '', vacantSince: '', fee: 6.5 }
    ];
    const deals = [
      { id: 'd1', pipe: 'mgmt', stage: 'Enquiry', contact: 'c12', title: 'Oran Park 4 bed, switching agents', value: 2900, stageAt: d(-2), created: d(-2) },
      { id: 'd2', pipe: 'mgmt', stage: 'Appraisal booked', contact: 'c13', title: 'Leppington new build, handover Feb', value: 2600, stageAt: d(-5), created: d(-9) },
      { id: 'd3', pipe: 'mgmt', stage: 'Proposal sent', contact: 'c14', title: 'Minto investor, 2 townhouses', value: 4700, stageAt: d(-10), created: d(-21) },
      { id: 'd4', pipe: 'mgmt', stage: 'Signed', contact: 'c23', title: '27 Cattai Rd, Leppington', value: 2500, stageAt: d(-1), created: d(-30) },
      { id: 'd5', pipe: 'sales', stage: 'Appraisal', contact: 'c15', title: 'Narellan family home', value: 1150000, stageAt: d(-3), created: d(-3) },
      { id: 'd6', pipe: 'sales', stage: 'Appraisal', contact: 'c3', title: '41 Kavanagh Ave, sell after tenant leaves?', value: 1080000, stageAt: d(-1), created: d(-1) },
      { id: 'd7', pipe: 'sales', stage: 'Listed', contact: 'c16', title: 'Camden townhouse', value: 865000, stageAt: d(-12), created: d(-40) },
      { id: 'd8', pipe: 'sales', stage: 'Settled', contact: 'c17', title: '6 Argyle St, Camden', value: 1020000, stageAt: d(-362), created: d(-460), settled: d(-362) },
      { id: 'd9', pipe: 'lease', stage: 'Inspected', contact: 'c18', title: '9 Lantana Ave, Ingleburn', value: 590, stageAt: d(-1), created: d(-4), prop: 'p5' },
      { id: 'd10', pipe: 'lease', stage: 'Applied', contact: 'c19', title: '9 Lantana Ave, Ingleburn', value: 590, stageAt: d(-2), created: d(-6), prop: 'p5' },
      { id: 'd11', pipe: 'lease', stage: 'Enquiry', contact: 'c20', title: '41 Kavanagh Ave, Gregory Hills', value: 750, stageAt: d(0), created: d(0), prop: 'p4' }
    ];
    const jobs = [
      { id: 'j1', no: 1001, prop: 'p1', desc: 'Hot water system leaking in laundry', category: 'Hot water', tradie: 'c21', opened: d(-3), status: 'Work order sent', workOrderAt: d(-3) + 'T09:10', key: 'sampleWorkOrder01' },
      { id: 'j2', no: 1002, prop: 'p3', desc: 'Garage door motor not responding', category: 'Doors and windows', tradie: 'c22', opened: d(-9), status: 'Awaiting owner approval', estimate: 780, quoteNotes: 'Motor has burnt out. Replace with a new unit and remotes.', approvalSentAt: d(-2) + 'T14:00', approveKey: 'sampleApprove002', key: 'sampleWorkOrder02' },
      { id: 'j3', no: 1003, prop: 'p7', desc: 'Smoke alarm chirping in hallway', category: 'Smoke alarm', tradie: 'c22', opened: d(-4), status: 'Booked', workOrderAt: d(-4) + 'T10:00', bookedFor: d(1) + 'T10:00', key: 'sampleWorkOrder03' }
    ];
    const apps = [
      { id: 'a1', prop: 'p5', contact: 'c19', deal: 'd10', status: 'New', submittedAt: d(-2) + 'T15:20', applicants: [{ name: 'Josh Carter', phone: '0442 555 402', email: 'josh.carter@example.com', employer: 'Campbelltown Hospital', employedSince: d(-900), income: 1950 }, { name: 'Ella Carter', phone: '0442 555 403', email: 'ella.carter@example.com', employer: 'Macarthur Square retail', employedSince: d(-400), income: 900 }], curAddr: '12 Hoxton Park Rd, Liverpool', curRent: 520, reason: 'Need a third bedroom', prevAgent: { name: 'Liverpool Rentals', email: 'pm@liverpoolrentals.example.com' }, moveIn: d(10), term: '12 months', adults: 2, kids: 1, pets: 'None', docs: [], refs: { prev: { status: 'sent', key: 'sampleRefPrev001', name: 'Liverpool Rentals', email: 'pm@liverpoolrentals.example.com' } } }
    ];
    const bookings = [
      { id: 'b1', prop: 'p5', contact: 'c18', when: d(2) + 'T10:00', at: d(-1) + 'T11:45' }
    ];
    const tasks = [
      { id: 't1', title: 'Call Priya about arrears on Banksia St', due: d(0), done: false, contact: 'c1', prop: 'p1' },
      { id: 't2', title: 'Prepare monthly owner statements', due: d(1), done: false },
      { id: 't3', title: 'Key handover and photos at Cattai Rd', due: d(2), done: false, contact: 'c23', prop: 'p8' }
    ];
    const log = [
      { id: 'l1', at: d(-1) + 'T16:10', text: 'Olivia Brown signed the management agreement for 27 Cattai Rd', kind: 'deal', contact: 'c23' },
      { id: 'l2', at: d(-1) + 'T11:42', text: 'Mei Lin inspected 9 Lantana Ave', kind: 'deal', contact: 'c18' },
      { id: 'l3', at: d(-2) + 'T09:15', text: 'New landlord enquiry from Sam Kovac (website)', kind: 'lead', contact: 'c12' },
      { id: 'l4', at: d(-3) + 'T14:30', text: 'Maintenance job raised: hot water leak at 14 Banksia St', kind: 'job', prop: 'p1' }
    ];
    return { contacts, props, deals, jobs, apps, bookings, tasks, log };
  }
  root.SOLE_SAMPLE = make;
  if (typeof module !== 'undefined') module.exports = make;
})(typeof window !== 'undefined' ? window : globalThis);
