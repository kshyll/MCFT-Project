const SUPABASE_URL = 'https://pmnkooqadiukqvinxyny.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable__xcv8rWT-h-EEDuhFqSBAA_w5kdf_PR';

const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

async function run(query) {
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    return data;
}

// Local (not UTC) calendar date as YYYY-MM-DD, optionally shifted by N days.
// toISOString() is UTC, which is a day behind in the Philippines before 8 AM.
function localDateString(offsetDays = 0) {
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${d.getFullYear()}-${mm}-${dd}`;
}

function percent(part, total) {
    return total ? Math.round(part / total * 100) : 0;
}

const api = {
    async getSummary() {
        const [employees, certs, trainings, empSkills] = await Promise.all([
            run(db.from('employees').select('id, status')),
            run(db.from('certifications').select('employee_id, expires_on, verified')),
            run(db.from('trainings').select('employee_id, status')),
            run(db.from('employee_skills').select('employee_id, skills(name)'))
        ]);

        const today = localDateString();
        const in30  = localDateString(30);
        const totalEmployees = employees.length;
        let activeEmployees = 0;
        for (const e of employees) {
            if (e.status === 'Active') { activeEmployees++; }
        }
        let active = 0, expiring = 0, expired = 0, pending = 0;
        const employeesWithActiveCert = new Set();
        const employeesWithAnyCert = new Set();

        for (const c of certs) {
            employeesWithAnyCert.add(c.employee_id);

            if (c.expires_on !== null && c.expires_on < today) {
                expired++;
            } else {
                active++;
                employeesWithActiveCert.add(c.employee_id);
                if (c.expires_on !== null && c.expires_on <= in30) {
                    expiring++;
                }
            }
            if (c.verified === false) { pending++; }
        }
        let completed = 0, inProgress = 0, notCompleted = 0;
        const employeesWithTraining = new Set();
        for (const t of trainings) {
            employeesWithTraining.add(t.employee_id);
            if (t.status === 'Completed') { completed++; }
            else if (t.status === 'In Progress') { inProgress++; }
            else { notCompleted++; }
        }
        const employeesWithSkill = new Set();
        const skillCounts = Object.create(null);
        for (const s of empSkills) {
            employeesWithSkill.add(s.employee_id);
            const name = s.skills ? s.skills.name : null;
            if (name) {
                skillCounts[name] = (skillCounts[name] || 0) + 1;
            }
        }
        const skillNames = Object.keys(skillCounts).sort(function (a, b) {
            return skillCounts[b] - skillCounts[a];
        });
        let complete = 0;
        for (const e of employees) {
            if (employeesWithSkill.has(e.id) && employeesWithAnyCert.has(e.id) && employeesWithTraining.has(e.id)) {
                complete++;
            }
        }

        return {
            totalEmployees: totalEmployees,
            activeEmployees: activeEmployees,
            inactiveEmployees: totalEmployees - activeEmployees,
            activeCerts: active,
            expiringCerts: expiring,
            expiredCerts: expired,
            pendingCerts: pending,
            percentWithActiveCert: percent(employeesWithActiveCert.size, totalEmployees),
            trainingCompleted: completed,
            trainingInProgress: inProgress,
            trainingNotCompleted: notCompleted,
            trainingRate: percent(completed, trainings.length),
            mostSkill: skillNames.length > 0 ? skillNames[0] : '-',
            leastSkill: skillNames.length > 0 ? skillNames[skillNames.length - 1] : '-',
            qualityScore: percent(complete, totalEmployees),
            missingSkills: percent(totalEmployees - employeesWithSkill.size, totalEmployees),
            missingCerts: percent(totalEmployees - employeesWithAnyCert.size, totalEmployees),
            missingTraining: percent(totalEmployees - employeesWithTraining.size, totalEmployees)
        };
    },


    async getEmployees(search = '', limit = 10) {
        return (await this.getAllEmployees({ search })).slice(0, limit);
    },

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

        const today = localDateString();
        const in30 = localDateString(30);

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
        if (filters.position) query = query.eq('position', filters.position);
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
        const ext = (file.name.includes('.') ? file.name.split('.').pop() : 'bin')
            .toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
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