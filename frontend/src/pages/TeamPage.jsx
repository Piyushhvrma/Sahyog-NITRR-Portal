import React, { useState } from 'react';
import { FaSearch, FaUser } from 'react-icons/fa';
import '../styles2/TeamPage.css';

const domainSections = [
  {
    title: "Event Management (EM)",
    id: "em",
    members: [
      { name: "Akshad Ajay Gajapure", role: "Head", branch: "Chem" },
      { name: "Anish Gupta", role: "Head", branch: "Mining" },
      { name: "Deepanshu Sahu", role: "Head", branch: "IT" },
      { name: "Gaurav Kumar", role: "Head", branch: "Civil" },
      { name: "Lishanshu Dewangan", role: "Head", branch: "Mining" },
      { name: "Ashika Jain", role: "Core", branch: "EE" },
      { name: "Atharv Singh", role: "Core", branch: "Mining" },
      { name: "Bangarugari Ramya", role: "Core", branch: "Mining" },
      { name: "Deepak Sahu", role: "Core", branch: "Biotech" },
      { name: "Lakshya Bhadoriya", role: "Core", branch: "Chem" },
      { name: "M Vishwanath", role: "Core", branch: "IT" },
      { name: "Mohini Vastarakar", role: "Core", branch: "Mech" },
      { name: "Pawni Agrawal", role: "Core", branch: "Meta" },
      { name: "Polepally Hasini", role: "Core", branch: "EE" },
      { name: "Puran Nath Bhargav", role: "Core", branch: "Meta" },
      { name: "Sahil Sahu", role: "Core", branch: "Meta" },
      { name: "Samiksha Sahu", role: "Core", branch: "EE" },
      { name: "Thrisha Cheepurupalli", role: "Core", branch: "Chem" },
      { name: "Ananya Mondal", role: "Mentor", branch: "Chem" },
      { name: "Ashish Bhaskar", role: "Mentor", branch: "Meta" },
      { name: "Astha Keshariya", role: "Mentor", branch: "ECE" },
      { name: "Bhoomi Chhablani", role: "Mentor", branch: "IT" },
      { name: "Devisha Sahu", role: "Mentor", branch: "Meta" },
      { name: "Dharavath Rajeshwari", role: "Mentor", branch: "Chem" },
      { name: "Dungar Ram", role: "Mentor", branch: "Chem" },
      { name: "Kumari Deepsikha", role: "Mentor", branch: "IT" },
      { name: "Prem Biswas", role: "Mentor", branch: "Chem" },
      { name: "Rahul Kannaojiya", role: "Mentor", branch: "Chem" },
      { name: "Rishabh Shukla", role: "Mentor", branch: "Mining" },
      { name: "Rishabh Shukla", role: "Mentor", branch: "EE" },
      { name: "Rishabh Shukla", role: "Mentor", branch: "CSE" },
      { name: "Rishabh Shukla", role: "Mentor", branch: "CSE" },
      { name: "Rishabh Shukla", role: "Mentor", branch: "Mining" },
      { name: "Rishabh Shukla", role: "Mentor", branch: "Mining" },
      { name: "Rishabh Shukla", role: "Mentor", branch: "Chem" },
    ]
  },
  {
    title: "Public Relations (PR)",
    id: "pr",
    members: [
      { name: "Ankita Singh", role: "Head", branch: "Chem" },
      { name: "Avik Mandal", role: "Head", branch: "Chem" },
      { name: "Sarita Patel", role: "Head", branch: "Mining" },
      { name: "Tejas Shriramwar", role: "Head", branch: "Chem" },
      { name: "Aditya Upadhyay", role: "Core", branch: "EE" },
      { name: "Arif Ansari", role: "Core", branch: "Chem" },
      { name: "Arpit Jaiswal", role: "Core", branch: "EE" },
      { name: "Baby Afrida", role: "Core", branch: "Meta" },
      { name: "Lucky Singh", role: "Core", branch: "Chem" },
      { name: "Nupur Deshmukh", role: "Core", branch: "Chem" },
      { name: "Prabhat Pathak", role: "Core", branch: "Chem" },
      { name: "Prem Kshirsagar", role: "Core", branch: "Chem" },
      { name: "Saurav Kumar", role: "Core", branch: "Civil" },
      { name: "Shivang Vaidya", role: "Core", branch: "Chem" },
      { name: "Soham Wankhade", role: "Core", branch: "EE" },
      { name: "Suryansh Singh", role: "Core", branch: "ECE" },
      { name: "Alok Pandey", role: "Mentor", branch: "Civil" },
      { name: "Arpit", role: "Mentor", branch: "Mining" },
      { name: "Dhruv Sharma", role: "Mentor", branch: "Chem" },
      { name: "Honey Poptani", role: "Mentor", branch: "BioMed" },
      { name: "Lekhank Chandrakar", role: "Mentor", branch: "Biotech" },
      { name: "Mayank Kumar Sahu", role: "Mentor", branch: "CSE" },
      { name: "Mayas Maithil", role: "Mentor", branch: "CSE" },
      { name: "Nidhi Kumri", role: "Mentor", branch: "Meta" },
      { name: "Nihal Nayak", role: "Mentor", branch: "Chem" },
      { name: "Om Shrivastava", role: "Mentor", branch: "Chem" },
      { name: "Rohnit Sinha", role: "Mentor", branch: "Meta" },
      { name: "Tejas Chandrakar", role: "Mentor", branch: "Civil" },
      { name: "Vidhi Homshankar Katre", role: "Mentor", branch: "CSE" },
      { name: "Vishnu Gurar", role: "Mentor", branch: "Chem" },
      { name: "Aman Patel", role: "Mentor", branch: "Meta" },
    ]
  },
  {
    title: "Design Team",
    id: "design",
    members: [
      { name: "Arpita Hira", role: "Head", branch: "Mech" },
      { name: "MD Shahid Alam", role: "Head", branch: "Civil" },
      { name: "Aditya Kumar", role: "Core", branch: "Civil" },
      { name: "Ayush Kumar Ram", role: "Core", branch: "CSE" },
      { name: "Babita Khutey", role: "Core", branch: "ECE" },
      { name: "Dova Sathvika", role: "Core", branch: "IT" },
      { name: "Shubham Kumar", role: "Core", branch: "Mining" },
      { name: "Amit Kumawat", role: "Mentor", branch: "Civil" },
      { name: "Jyoti Rajput", role: "Mentor", branch: "Chem" },
      { name: "Mahi Swarnkar", role: "Mentor", branch: "BioMed" },
      { name: "Rupesh Kumar K", role: "Mentor", branch: "Chem" },
      { name: "Sahil Sinha", role: "Mentor", branch: "Meta" },
      { name: "Sweta Kumari", role: "Mentor", branch: "Chem" },
      { name: "Ujjaini Mondal", role: "Mentor", branch: "" },
    ]
  },
  {
    title: "Video Editing (VE)",
    id: "ve",
    members: [
      { name: "Adarsh Kumar", role: "Head", branch: "Chem" },
      { name: "Chiranjeev Anil Shekokar", role: "Core", branch: "IT" },
      { name: "Vivek Yadav", role: "Core", branch: "IT" },
      { name: "Amil Ghoshi Thakur", role: "Mentor", branch: "IT" },
      { name: "Aryan Verma", role: "Mentor", branch: "IT" },
      { name: "Prince Kumar", role: "Mentor", branch: "IT" },
      { name: "Vedant Agarwal", role: "Mentor", branch: "IT" },
    ]
  },
  {
    title: "Documentation Team",
    id: "documentation",
    members: [
      { name: "Divyanshi Soni", role: "Head", branch: "IT" },
      { name: "Rubeena Roy", role: "Head", branch: "IT" },
      { name: "Aditya Singh", role: "Core", branch: "IT" },
      { name: "Apurva Choudhary", role: "Core", branch: "IT" },
      { name: "Astha Shukla", role: "Core", branch: "IT" },
      { name: "Palak Patil", role: "Core", branch: "IT" },
      { name: "Praveen Sahu", role: "Core", branch: "IT" },
      { name: "Pushkar Sahu", role: "Core", branch: "IT" },
      { name: "Panduru Shushma", role: "Core", branch: "IT" },
      { name: "Anuj Chandra Jha", role: "Mentor", branch: "IT" },
      { name: "Mitali Saini", role: "Mentor", branch: "IT" },
      { name: "Pratyush Raj", role: "Mentor", branch: "CSE" },
      { name: "Shreyansh Suryawanshi", role: "Mentor", branch: "IT" },
      { name: "Vinit Gandhi", role: "Mentor", branch: "IT" },
      { name: "Yashasvi Saluja", role: "Mentor", branch: "IT" },
      { name: "Sanistha Yadav", role: "Mentor", branch: "IT" },
    ]
  },
  {
    title: "Sponsorship Team",
    id: "spons",
    members: [
      { name: "Himanshu", role: "Head", branch: "IT" },
      { name: "Piyush Verma", role: "Head", branch: "IT" },
      { name: "Aakansha Singh", role: "Mentor", branch: "IT" },
      { name: "Kshitij Sharma", role: "Mentor", branch: "IT" },
      { name: "Rishabh Gupta", role: "Mentor", branch: "IT" },
      { name: "Sairaj Gupta", role: "Mentor", branch: "IT" },
      { name: "Sanyam Gupta", role: "Mentor", branch: "IT" },
      { name: "Shashank Sharma", role: "Mentor", branch: "IT" },
      { name: "Suraj Gond", role: "Mentor", branch: "IT" },
      { name: "Yashasva Bhalla", role: "Mentor", branch: "IT" },
      { name: "Darshit Golchha", role: "Core", branch: "IT" },
      { name: "Dipika Sinha", role: "Core", branch: "IT" },
      { name: "Harsh Matlani", role: "Core", branch: "IT" },
      { name: "Sejal Jain", role: "Core", branch: "IT" },
      { name: "Abhishek Dubey", role: "Core", branch: "IT" },
      { name: "Vishal Gupta", role: "Core", branch: "IT" },
      { name: "Rituraj S Yadav", role: "Core", branch: "IT" },
    ]
  },
  {
    title: "Marketing & Analytics (M&A)",
    id: "ma",
    members: [
      { name: "Ayush Sahu", role: "Head", branch: "IT" },
      { name: "Rishabh Sarwa", role: "Head", branch: "IT" },
      { name: "Sameer Dansena", role: "Core", branch: "IT" },
      { name: "Vanshika Diwan", role: "Core", branch: "IT" },
      { name: "Aditi Sharma", role: "Mentor", branch: "IT" },
      { name: "Archit Tiwari", role: "Mentor", branch: "IT" },
      { name: "Ashutosh", role: "Mentor", branch: "IT" },
      { name: "Piyush Kumar Sahu", role: "Mentor", branch: "IT" },
    ]
  }
];

export default function TeamPage() {
  const [selectedDomain, setSelectedDomain] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  const filteredSections = domainSections.map(section => {
    const matchesDomainFilter = selectedDomain === 'all' || section.id === selectedDomain;
    if (!matchesDomainFilter) return null;

    const filteredMembers = section.members.filter(member =>
      member.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      member.role.toLowerCase().includes(searchQuery.toLowerCase()) ||
      member.branch.toLowerCase().includes(searchQuery.toLowerCase())
    );

    if (filteredMembers.length === 0) return null;

    return {
      ...section,
      members: filteredMembers
    };
  }).filter(Boolean);

  return (
    <div className="team-page">
      <div className="team-shell">

        {/* Header Section */}
        <header className="team-hero">
          <span className="team-hero-eyebrow">Team Sahyog</span>
          <h1 className="team-hero-title">
            Sahyog Club <span>Team Directory</span>
          </h1>
          <p className="team-hero-subtitle">
            Explore our talented members and domain heads organized cleanly below.
          </p>
        </header>

        {/* Filter Tabs & Search Bar */}
        <div className="team-toolbar">

          <div className="team-tabs">
            {[
              { id: 'all', label: 'All Domains' },
              { id: 'em', label: 'Event Management' },
              { id: 'pr', label: 'PR' },
              { id: 'design', label: 'Design' },
              { id: 've', label: 'Video Editing' },
              { id: 'documentation', label: 'Documentation' },
              { id: 'spons', label: 'Sponsorship' },
              { id: 'ma', label: 'M&A' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSelectedDomain(tab.id)}
                className={`team-tab ${selectedDomain === tab.id ? 'is-active' : ''}`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="team-search">
            <span className="team-search-icon">
              <FaSearch size={14} />
            </span>
            <input
              type="text"
              placeholder="Search member, role, branch..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
        </div>

        {/* Sections */}
        {filteredSections.length > 0 ? (
          <div className="team-sections">
            {filteredSections.map((section) => (
              <section key={section.id} className="team-section">

                <div className="team-section-head">
                  <h2>{section.title}</h2>
                  <span className="team-section-count">
                    {section.members.length} {section.members.length === 1 ? 'member' : 'members'}
                  </span>
                </div>

                <div className="team-grid">
                  {section.members.map((member, idx) => (
                    <article key={idx} className="team-card">
                      {/* Avatar Box */}
                      <div className="team-avatar">
                        <FaUser />
                      </div>

                      {/* Name */}
                      <h3 className="team-name">{member.name}</h3>

                      {/* Role (displays just Head, Core, or Mentor) */}
                      <span className={`team-role team-role--${member.role.toLowerCase()}`}>
                        {member.role}
                      </span>

                      {/* Branch Badge */}
                      {member.branch && (
                        <div className="team-branch">
                          BRANCH: {member.branch}
                        </div>
                      )}
                    </article>
                  ))}
                </div>

              </section>
            ))}
          </div>
        ) : (
          <div className="team-empty">
            <p>No team members found matching your search criteria.</p>
          </div>
        )}

      </div>
    </div>
  );
}
