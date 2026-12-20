NOAA CDP Radio Occultation Dashboard
====================================

Daily counts of **publicly available** commercial GNSS radio occultation (RO)
profiles bought by NOAA's `Commercial Data Program
<https://www.nesdis.noaa.gov/data-research-services/commercial-data-program>`_,
counted from the near-real-time archive of UCAR's COSMIC Data Analysis and
Archive Center (CDAAC). Updated once a day.

Latest day
----------

.. cdp-chart:: summary

Last 90 days
------------

The dashed line is the total number of profiles per day that NOAA has
contracted for on each date (see :doc:`contracts`).

.. cdp-chart:: stacked
   :days: 90
   :height: 380
   :caption: Daily published RO profiles by vendor, last 90 days

Full record
-----------

.. cdp-chart:: stacked
   :days: 0
   :height: 380
   :caption: Daily published RO profiles by vendor, full record

Satellites per day
------------------

Number of different satellites that the day's published profiles came from,
per vendor.

.. cdp-chart:: satellites
   :days: 0
   :height: 320
   :caption: Satellites with published RO profiles per day, by vendor

Last 14 days
------------

.. cdp-chart:: table
   :days: 14

.. toctree::
   :hidden:

   vendors/index
   contracts
   methods
