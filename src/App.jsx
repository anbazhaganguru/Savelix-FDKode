import React from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import Layout from './website/components/layout/Layout';
import CrmApp from './crm/App';
import Home from './website/pages/Home';
import About from './website/pages/About';
import Services from './website/pages/Services';
import Conditions from './website/pages/Conditions';
import EducationInternship from './website/pages/EducationInternship';
import WhySavelix from './website/pages/WhySavelix';
import Contact from './website/pages/Contact';
import NotFound from './website/pages/NotFound';
import PsychiatricCare from './website/pages/services/PsychiatricCare';
import PsychologicalCounselling from './website/pages/services/PsychologicalCounselling';
import PsychiatricRehabilitation from './website/pages/services/PsychiatricRehabilitation';
import FamilyCounselling from './website/pages/services/FamilyCounselling';
import SubstanceUseSupport from './website/pages/services/SubstanceUseSupport';
import ChildAdolescentCounselling from './website/pages/services/ChildAdolescentCounselling';
import InpatientSafetyMonitoring from './website/pages/services/InpatientSafetyMonitoring';

/**
 * SAVELIX Application Router
 *
 * Configured in strict adherence to SAVELIX Website Content & Structure Plan (Pages 2 & 15).
 * All approved navigation destinations are routed cleanly within the shared Layout shell.
 * CRM operational platform routes are namespaced under /crm/* with dedicated AppShell & RBAC.
 */
export default function App() {
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <Routes>
        {/* CRM Application Shell (Dedicated RBAC, AuthContext, Sidebar & Header) */}
        <Route path="crm/*" element={<CrmApp />} />

        {/* Public Website Shell */}
        <Route path="/" element={<Layout />}>
          {/* Main Home Route with Hero */}
          <Route index element={<Home />} />

          {/* About Us */}
          <Route path="about" element={<About />} />

          {/* Services Directory Overview */}
          <Route path="services" element={<Services />} />

          {/* Dedicated Service Routes */}
          <Route path="services/psychiatric-care" element={<PsychiatricCare />} />
          <Route path="services/psychological-counselling" element={<PsychologicalCounselling />} />
          <Route path="services/psychiatric-rehabilitation" element={<PsychiatricRehabilitation />} />
          <Route path="services/family-counselling" element={<FamilyCounselling />} />
          <Route path="services/substance-use-support" element={<SubstanceUseSupport />} />
          <Route path="services/child-adolescent-counselling" element={<ChildAdolescentCounselling />} />
          <Route path="services/inpatient-safety-monitoring" element={<InpatientSafetyMonitoring />} />

          {/* Conditions We Support */}
          <Route path="conditions" element={<Conditions />} />

          {/* Education & Internship */}
          <Route path="education-internship" element={<EducationInternship />} />

          {/* Why Savelix */}
          <Route path="why-savelix" element={<WhySavelix />} />

          {/* Contact Us */}
          <Route path="contact" element={<Contact />} />

          {/* 404 Fallback within Layout */}
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
