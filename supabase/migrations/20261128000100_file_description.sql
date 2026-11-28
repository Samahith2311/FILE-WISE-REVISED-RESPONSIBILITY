-- A one-line description under each file's title.
alter table public.files add column description text not null default '';

-- Same as in 20261126001700_activity_triggers.sql, with "description" added to the
-- edited-fields list (FIELD_LABELS order in src/repo/shared.ts).
create or replace function private.log_files()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_fields text[];
begin
  if private.skip_log() then
    return null;
  end if;
  if tg_op = 'INSERT' then
    perform private.log_activity(format('Added file %s "%s"', new.code, new.title), new.id, '{}');
  elsif tg_op = 'DELETE' then
    perform private.log_activity(format('Deleted file %s "%s"', old.code, old.title), null, '{}');
  else
    -- Only the fields a user edits (FIELD_LABELS), and only those that changed.
    v_fields := array_remove(array[
      case when new.title is distinct from old.title then 'title' end,
      case when new.description is distinct from old.description then 'description' end,
      case when new.maintainer is distinct from old.maintainer then 'maintainer' end,
      case when new.previous_maintainer is distinct from old.previous_maintainer then 'previous maintainer' end,
      case when (new.presented_criteria, new.presented_person, new.presented_proposed)
        is distinct from (old.presented_criteria, old.presented_person, old.presented_proposed) then 'presented in' end,
      case when new.previous_presentation is distinct from old.previous_presentation then 'previous presentation' end,
      case when new.related_criteria is distinct from old.related_criteria then 'related criteria' end,
      case when new.physical_location is distinct from old.physical_location then 'physical location' end,
      case when new.notes is distinct from old.notes then 'notes' end
    ], null);
    if cardinality(v_fields) > 0 then
      perform private.log_activity(format('Edited %s of %s', array_to_string(v_fields, ', '), new.code), new.id, '{}');
    end if;
  end if;
  return null;
end;
$$;

revoke execute on function private.log_files() from public, anon;

-- Fill the descriptions on a database that already has the files (from
-- scripts/descriptions.json). Only empty descriptions are set, and with no
-- signed-in user nothing is logged. On a fresh database there are no files yet,
-- so this does nothing and seed.sql brings the descriptions instead.
update public.files f
set description = v.description
from (values
  ('D01', 'Approved vision and mission statements with approval records and display evidence.'),
  ('D02', 'Department profile, history, intake, programmes offered and key milestones.'),
  ('D03', 'Register of letters and documents received by the department.'),
  ('D04', 'Register of letters and documents sent out by the department.'),
  ('D05', 'Leave taken and balance for every staff member, by leave type.'),
  ('D06', 'Circulars and notices received from the institute, filed by date.'),
  ('D07', 'Circulars and notices issued by the department, filed by date.'),
  ('D08', 'Letters exchanged with VTU, AICTE, UGC and government offices.'),
  ('D09', 'Institute and department calendar of events for each semester.'),
  ('D10', 'Service rules, staff handbook, standard procedures and code of conduct.'),
  ('D11', 'Class, lab and individual faculty timetables for each semester.'),
  ('D12', 'Work assigned to staff and reports confirming each task was completed.'),
  ('D13', 'Holds the academic files A01 to A52; its score averages them.'),
  ('D14', 'Floor areas of classrooms, labs, cabins and other department spaces.'),
  ('D15', 'Purchase requests, quotations, orders and invoices for department items.'),
  ('D16', 'Yearly budget proposals and statements of how funds were used.'),
  ('D17', 'Record of assets moved between labs, rooms or departments.'),
  ('D18', 'Register of department assets with location and stock details.'),
  ('D19', 'Issue and balance of consumable items used in labs and offices.'),
  ('D20', 'Periodic stock verification reports with shortages and their resolution.'),
  ('D21', 'First aid box locations, contents and refill records.'),
  ('D22', 'Fire extinguisher locations, refill dates and safety drill records.'),
  ('D23', 'Statutory committees required by regulators, with members and minutes.'),
  ('D24', 'Institute-level committees the department serves on, with members and minutes.'),
  ('D25', 'Student association office bearers, activities and event reports.'),
  ('D26', 'Income and expenditure accounts of the department association.'),
  ('D27', 'Department library books, journals, issue register and stock.'),
  ('D28', 'Event reports, photographs and newspaper coverage of department activities.'),
  ('D29', 'Annual reports summarising each year''s department achievements and activities.'),
  ('D30', 'Approved competency-based scheme and syllabus with approval records.'),
  ('D31', 'Board of Studies constitution, meeting notices, minutes and approvals.'),
  ('D32', 'Board of Examiners constitution, meeting minutes and examiner panels.'),
  ('D33', 'Institute OBE Philosophy 2.0 document and how the department applies it.'),
  ('A01', 'Personal, qualification and service records of every faculty member.'),
  ('A02', 'Admission and personal details of students in every batch.'),
  ('A03', 'Notices and minutes of HoD meetings with non-teaching staff.'),
  ('A04', 'Notices and minutes of HoD meetings with teaching staff.'),
  ('A05', 'Resumes received from job applicants for department posts.'),
  ('A06', 'Students short of attendance, notices sent and follow-up action.'),
  ('A07', 'Elective courses offered each semester and student choices.'),
  ('A08', 'Batch list, guide allotment, reviews and final reports of major projects.'),
  ('A09', 'Seminar topics, schedules, evaluations and reports of student seminars.'),
  ('A10', 'VTU syllabus copies for batches under the non-autonomous scheme.'),
  ('A11', 'Mini-project batches, reports and evidence of deployed projects.'),
  ('A12', 'Subjects allotted to each faculty member every semester.'),
  ('A13', 'Internal test question papers, answer scripts and marks records.'),
  ('A14', 'Final continuous internal evaluation marks submitted for each course.'),
  ('A15', 'Semester result sheets and subject-wise result analysis.'),
  ('A16', 'Record of departmental events held over the years.'),
  ('A17', 'Industrial visit permissions, student lists and visit reports.'),
  ('A18', 'Expert lecture invitations, attendance and session reports.'),
  ('A19', 'Student internship offers, completion certificates and reports.'),
  ('A20', 'Lab batches and faculty assigned to each lab session.'),
  ('A21', 'Letters and requests submitted by students to the department.'),
  ('A22', 'List of detained students with reasons and communication sent.'),
  ('A23', 'Training sessions held, placement drives and students placed.'),
  ('A24', 'Mentor allotment, mentoring meeting records and student follow-up.'),
  ('A25', 'Student participation in sports, cultural and other extra-curricular events.'),
  ('A26', 'Notices and minutes of parent meetings with the HoD and mentors.'),
  ('A27', 'Practical exam schedules, examiners, batches and mark sheets.'),
  ('A28', 'Remuneration claims and payments for practical examination duties.'),
  ('A29', 'Built-up area of department spaces and the assets in each.'),
  ('A30', 'Software licences and agreements held by the department.'),
  ('A31', 'Equipment calibration certificates, guarantee cards and warranty records.'),
  ('A32', 'Faculty and student memberships in professional bodies.'),
  ('A33', 'Faculty memberships on journal and conference editorial boards.'),
  ('A34', 'Consultancy work undertaken, with agreements and revenue earned.'),
  ('A35', 'Funded research projects with sanction letters and progress reports.'),
  ('A36', 'Signed MoUs and records of activities with industry partners.'),
  ('A37', 'Brochures and invitations for workshops and FDPs received or issued.'),
  ('A38', 'Certificates of FDPs, SDPs and workshops attended by faculty.'),
  ('A39', 'Reports of FDPs, SDPs and workshops organised by the department.'),
  ('A40', 'Ph.D. registrations, progress reports and review records of faculty.'),
  ('A41', 'Faculty research papers in Scopus-indexed and other journals.'),
  ('A42', 'Alumni contacts, current positions and alumni interaction records.'),
  ('A43', 'Department Advisory Committee constitution, meeting minutes and recommendations.'),
  ('A44', 'Department Executive Committee constitution, meeting minutes and decisions.'),
  ('A45', 'Faculty membership of BoS, BoE and other academic bodies.'),
  ('A46', 'Add-on and value-added courses offered, with participants and outcomes.'),
  ('A47', 'Awards and recognition received by faculty and students.'),
  ('A48', 'Financial support given to faculty for conferences, memberships and research.'),
  ('A49', 'Peer observation of teaching sessions and feedback given.'),
  ('A50', 'Records of professional counselling sessions for staff.'),
  ('A51', 'Staff confidential reports and signed letters of assurance.'),
  ('A52', 'New assignment formats tried in courses, with samples and evaluation.'),
  ('P01', 'How the vision, mission, PEOs and PSOs were formulated, with stakeholder input.'),
  ('P02', 'How vision, mission and PEOs reach students, staff and other stakeholders.'),
  ('P03', 'Programme curriculum structure and its compliance with regulator norms.'),
  ('P04', 'Curriculum quality reviews and alignment with the national education policy.'),
  ('P05', 'Course outcome statements and CO–PO/PSO mapping for every course.'),
  ('P06', 'Teaching initiatives and support given to weak and bright students.'),
  ('P07', 'Industry partnerships, internships and industrial training arranged for students.'),
  ('P08.1', 'Evidence for the major project component of the programme.'),
  ('P08.2', 'Mini and micro project records, outcomes and evaluations.'),
  ('P08.3', 'Project assessment process, rubrics and evaluation records.'),
  ('P09', 'Case studies and real-life examples used in teaching.'),
  ('P10', 'MOOC certifications earned by students.'),
  ('P11.1', 'Complex engineering problems and sustainability topics addressed in courses.'),
  ('P11.2', 'Evidence and assessment of how courses address the SDGs.'),
  ('P12', 'PO and PSO attainment results and the actions taken on them.'),
  ('P13', 'Quality checks of CIE and SEE question papers and evaluation.'),
  ('P14', 'Course files with plans, materials, assessments and attainment for each course.'),
  ('P15', 'Course outcome attainment and corrective actions for gaps.'),
  ('P16', 'Admission data and the entry quality of students admitted.'),
  ('P17', 'Student academic performance and success rate by batch.'),
  ('P18', 'Placement, higher studies and entrepreneurship records of graduates.'),
  ('P19', 'Student chapters of professional societies and the events they held.'),
  ('P20', 'Student publications, awards and participation in competitions.'),
  ('P21', 'Faculty profile, student-faculty ratio, retention and qualifications.'),
  ('P22', 'FDPs, STTPs and MOOCs completed by faculty.'),
  ('P23', 'Faculty support for innovative student projects and industry training.'),
  ('P24', 'Faculty research publications, patents, grants and consultancy.'),
  ('P25', 'Laboratories, centres of excellence and other facilities for the programme.'),
  ('P26', 'Laboratory maintenance schedules, safety measures and records.'),
  ('P27', 'Non-teaching staff profiles and their skill upgrade training.'),
  ('P28', 'Academic audit reports and continuous improvement actions.')
) as v (id, description)
where f.id = v.id and f.description = '';
