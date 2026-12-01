const SUPABASE_URL = 'https://pmnkooqadiukqvinxyny.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_HQ_U1PrRwEiOFRdbXeeyOw_i2E3PSGV';

const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

async function run(query) {
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    return data;
}

const api = {
    // =========================
    // DASHBOARD (index.html)
    // =========================
    async getDashboardStats() {
        const [employees, skills, certifications, trainings] = await Promise.all([
            run(db.from('employees').select('id, status')),
            run(db.from('employee_skills').select('id')),
            run(db.from('certifications').select('id, expires_on')),
            run(db.from('trainings').select('id, status'))
        ]);

        const today = new Date().toISOString().slice(0, 10);
        const in30 = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

        const activeEmployees = (employees || []).filter(e => e.status === 'Active').length;
        const expiringCerts = (certifications || []).filter(
            c => c.expires_on && c.expires_on >= today && c.expires_on <= in30
        ).length;
        const expiredCerts = (certifications || []).filter(
            c => c.expires_on && c.expires_on < today
        ).length;
        const pendingTrainings = (trainings || []).filter(
            t => t.status !== 'Completed'
        ).length;

        return {
            totalEmployees: (employees || []).length,
            activeEmployees,
            totalSkillRecords: (skills || []).length,
            expiringCerts,
            expiredCerts,
            pendingTrainings
        };
    },

    // =========================
    // EMPLOYEES (index.html & employees.html)
    // =========================
    // Used by app.js (dashboard recent-employees table and quick-action dropdowns)
    async getEmployees(search = '', limit = 10) {
        let query = db
            .from('employees')
            .select('id, employee_no, full_name, email, department, position, status')
            .order('full_name')
            .limit(limit);

        if (search) {
            const clean = search.replace(/[,()%*]/g, ' ');
            query = query.or(
                'full_name.ilike.%' + clean +
                '%,employee_no.ilike.%' + clean +
                '%,position.ilike.%' + clean + '%'
            );
        }
        return run(query);
    },

    // Used by app.js (dashboard summary cards and CSV report)
    async getSummary() {
        const [employees, empSkills, skills, certs, trainings] = await Promise.all([
            run(db.from('employees').select('id, status')),
            run(db.from('employee_skills').select('employee_id, skill_id')),
            run(db.from('skills').select('id, name')),
            run(db.from('certifications').select('employee_id, expires_on, verified')),
            run(db.from('trainings').select('employee_id, status'))
        ]);

        const today = new Date().toISOString().slice(0, 10);
        const in30 = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
        const pct = (n, d) => (d ? Math.round((n / d) * 100) : 0);

        const total = employees.length;
        const activeEmployees = employees.filter(e => e.status === 'Active').length;

        const activeCertRows = certs.filter(c => !c.expires_on || c.expires_on >= today);
        const employeesWithCert = new Set(activeCertRows.map(c => c.employee_id));
        const expiringCerts = certs.filter(
            c => c.expires_on && c.expires_on >= today && c.expires_on <= in30
        ).length;
        const expiredCerts = certs.filter(c => c.expires_on && c.expires_on < today).length;
        const pendingCerts = certs.filter(c => !c.verified).length;

        const trainingCompleted = trainings.filter(t => t.status === 'Completed').length;
        const trainingInProgress = trainings.filter(t => t.status === 'In Progress').length;
        const trainingNotCompleted = trainings.filter(t => t.status === 'Not Completed').length;

        // Skill coverage: how many employees have each skill
        const counts = {};
        skills.forEach(s => { counts[s.id] = 0; });
        empSkills.forEach(es => { if (es.skill_id in counts) counts[es.skill_id]++; });
        const sorted = skills.slice().sort((a, b) => counts[b.id] - counts[a.id]);
        const mostSkill = sorted.length ? sorted[0].name : '—';
        const leastSkill = sorted.length ? sorted[sorted.length - 1].name : '—';

        // Data quality: % of employees missing each record type
        const withSkills = new Set(empSkills.map(e => e.employee_id));
        const withTraining = new Set(trainings.map(t => t.employee_id));
        const missingSkills = pct(employees.filter(e => !withSkills.has(e.id)).length, total);
        const missingCerts = pct(employees.filter(e => !employeesWithCert.has(e.id)).length, total);
        const missingTraining = pct(employees.filter(e => !withTraining.has(e.id)).length, total);
        const qualityScore = Math.round(100 - (missingSkills + missingCerts + missingTraining) / 3);

        return {
            totalEmployees: total,
            activeEmployees,
            inactiveEmployees: total - activeEmployees,
            activeCerts: activeCertRows.length,
            percentWithActiveCert: pct(employeesWithCert.size, total),
            expiringCerts,
            expiredCerts,
            pendingCerts,
            trainingCompleted,
            trainingInProgress,
            trainingNotCompleted,
            trainingRate: pct(trainingCompleted, trainings.length),
            mostSkill,
            leastSkill,
            qualityScore,
            missingSkills,
            missingCerts,
            missingTraining
        };
    },

    async getAllEmployees(filters = {}) {
        let query = db
            .from('employees')
            .select('id, employee_no, full_name, email, department, position, status, created_at')
            .order('full_name');

        if (filters.search) {
            const clean = filters.search.replace(/[,()%*]/g, ' ');
            query = query.or(
                'full_name.ilike.%' + clean +
                '%,employee_no.ilike.%' + clean +
                '%,position.ilike.%' + clean + '%'
            );
        }
        if (filters.department) {
            query = query.eq('department', filters.department);
        }
        if (filters.status) {
            query = query.eq('status', filters.status);
        }
        return run(query);
    },

    addEmployee(values) {
        return run(db.from('employees').insert(values).select().single());
    },

    updateEmployee(id, values) {
        return run(db.from('employees').update(values).eq('id', id).select().single());
    },

    async getEmployeeProfile(employeeId) {
        const employee = await run(
            db.from('employees').select('*').eq('id', employeeId).single()
        );
        const skills = await run(
            db.from('employee_skills')
              .select('id, level, status, skills(name, category)')
              .eq('employee_id', employeeId)
        );
        const certifications = await run(
            db.from('certifications')
              .select('*')
              .eq('employee_id', employeeId)
              .order('expires_on', { ascending: true })
        );
        const trainings = await run(
            db.from('trainings')
              .select('*')
              .eq('employee_id', employeeId)
              .order('created_at', { ascending: false })
        );

        return { employee, skills, certifications, trainings };
    },

    async recordSkill({ employee_id, skill_name, level, category = 'General', status = 'Verified' }) {
        let skill = await run(
            db.from('skills').select('id').ilike('name', skill_name).maybeSingle()
        );

        if (!skill) {
            skill = await run(
                db.from('skills').insert({ name: skill_name, category }).select().single()
            );
        }

        return this.upsertEmployeeSkill({
            employee_id,
            skill_id: skill.id,
            level,
            status
        });
    },

    addCertification(values) {
        return run(db.from('certifications').insert(values).select().single());
    },

    addTraining(values) {
        return run(db.from('trainings').insert(values).select().single());
    },

    // =========================
    // SKILLS MATRIX (skills.html)
    // =========================
    async getSkillsMatrixData() {
        const [employees, skills, assignments] = await Promise.all([
            run(
                db.from('employees')
                  .select('id, employee_no, full_name, department, position, status')
                  .eq('status', 'Active')
                  .order('full_name')
            ),
            run(
                db.from('skills')
                  .select('id, name, category')
                  .order('category')
                  .order('name')
            ),
            run(
                db.from('employee_skills')
                  .select('id, employee_id, skill_id, level, status')
            )
        ]);

        return { employees, skills, assignments };
    },

    createSkill(values) {
        return run(db.from('skills').insert(values).select().single());
    },

    async upsertEmployeeSkill({ employee_id, skill_id, level, status }) {
        const existing = await run(
            db.from('employee_skills')
              .select('id')
              .eq('employee_id', employee_id)
              .eq('skill_id', skill_id)
              .maybeSingle()
        );

        if (existing && existing.id) {
            return run(
                db.from('employee_skills')
                  .update({ level, status })
                  .eq('id', existing.id)
                  .select()
                  .single()
            );
        }

        return run(
            db.from('employee_skills')
              .insert({ employee_id, skill_id, level, status })
              .select()
              .single()
        );
    },

    // =========================
    // COMPETENCIES & VERIFICATION (competencies.html)
    // =========================
    async getCompetencyRecords() {
        const [records, employees, skills] = await Promise.all([
            run(
                db.from('employee_skills')
                  .select(`
                      id,
                      employee_id,
                      skill_id,
                      level,
                      status,
                      employees ( id, employee_no, full_name, department, position ),
                      skills ( id, name, category )
                  `)
                  .order('id', { ascending: false })
            ),
            run(
                db.from('employees')
                  .select('id, employee_no, full_name, department, status')
                  .eq('status', 'Active')
                  .order('full_name')
            ),
            run(
                db.from('skills')
                  .select('id, name, category')
                  .order('name')
            )
        ]);

        return { records, employees, skills };
    },

    updateCompetencyStatus(recordId, status, level) {
        const payload = { status };
        if (level) payload.level = level;

        return run(
            db.from('employee_skills')
              .update(payload)
              .eq('id', recordId)
              .select()
              .single()
        );
    },

    // =========================
    // CERTIFICATIONS (certifications.html)
    // =========================
    async getAllCertifications() {
        const [certifications, employees] = await Promise.all([
            run(
                db.from('certifications')
                  .select(`
                      id,
                      employee_id,
                      name,
                      issuer,
                      issued_on,
                      expires_on,
                      verified,
                      evidence_url,
                      employees ( id, employee_no, full_name, department, position )
                  `)
                  .order('expires_on', { ascending: true, nullsFirst: false })
            ),
            run(
                db.from('employees')
                  .select('id, employee_no, full_name, department, status')
                  .eq('status', 'Active')
                  .order('full_name')
            )
        ]);

        return { certifications, employees };
    },

    updateCertification(id, values) {
        return run(
            db.from('certifications')
              .update(values)
              .eq('id', id)
              .select()
              .single()
        );
    },

    deleteCertification(id) {
        return run(db.from('certifications').delete().eq('id', id));
    },

    async uploadCertificationEvidence(employeeId, file) {
        const ext = file.name.split('.').pop();
        const safePath = `${employeeId}/${Date.now()}.${ext}`;

        const { error } = await db.storage
            .from('evidence')
            .upload(safePath, file, { upsert: true });

        if (error) throw new Error(error.message);

        const { data } = db.storage.from('evidence').getPublicUrl(safePath);
        return data.publicUrl;
    },

    // =========================
    // TRAINING & DEVELOPMENT (training.html)
    // =========================
    async getAllTrainings() {
        const [trainings, employees] = await Promise.all([
            run(
                db.from('trainings')
                  .select(`
                      id,
                      employee_id,
                      title,
                      provider,
                      completed_on,
                      status,
                      verified,
                      remarks,
                      created_at,
                      employees ( id, employee_no, full_name, department, position )
                  `)
                  .order('created_at', { ascending: false })
            ),
            run(
                db.from('employees')
                  .select('id, employee_no, full_name, department, status')
                  .eq('status', 'Active')
                  .order('full_name')
            )
        ]);

        return { trainings, employees };
    },

    updateTraining(id, values) {
        return run(
            db.from('trainings')
              .update(values)
              .eq('id', id)
              .select()
              .single()
        );
    },

    deleteTraining(id) {
        return run(db.from('trainings').delete().eq('id', id));
    },

    // =========================
    // REPORTS & ANALYTICS (reports.html)
    // =========================
    async getReportsDataset() {
        const [employees, skills, employeeSkills, certifications, trainings] = await Promise.all([
            run(
                db.from('employees')
                  .select('id, employee_no, full_name, department, position, status')
                  .order('full_name')
            ),
            run(
                db.from('skills')
                  .select('id, name, category')
                  .order('name')
            ),
            run(
                db.from('employee_skills')
                  .select('id, employee_id, skill_id, level, status')
            ),
            run(
                db.from('certifications')
                  .select('id, employee_id, name, issuer, issued_on, expires_on, verified')
            ),
            run(
                db.from('trainings')
                  .select('id, employee_id, title, provider, completed_on, status, verified')
            )
        ]);

        return { employees, skills, employeeSkills, certifications, trainings };
    },

};