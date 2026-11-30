# Place coverage (nearby hospitals, police/fire stations, shelters)

Made by `tools/place_coverage.py` from `src/data/places/`. **0 means we have none in our data; it does not prove there is none.**
All OpenStreetMap places are shown to people as **not checked**. Only places from an official list with an official source link are shown as official.

Totals: 34983 places in 64 districts: 33235 from OpenStreetMap (unverified), 1748 from official lists (fuel stations). Hospitals/clinics 3299, police/fire stations 819, shelters 55.

## Districts with weak data

| District | Places | Hospitals/clinics | Police/fire | Shelters | Missing |
|---|---|---|---|---|---|
| Bandarban | 83 | 8 | 11 | 0 | shelter |
| Barisal | 401 | 29 | 17 | 0 | shelter |
| Bogra | 1056 | 116 | 27 | 0 | shelter |
| Brahmanbaria | 171 | 13 | 2 | 0 | shelter |
| Chandpur | 90 | 9 | 4 | 0 | shelter |
| Chapai Nababganj | 216 | 14 | 7 | 0 | shelter |
| Chuadanga | 68 | 4 | 6 | 0 | shelter |
| Dhaka | 10705 | 905 | 167 | 0 | shelter |
| Dinajpur | 552 | 44 | 9 | 0 | shelter |
| Faridpur | 429 | 20 | 6 | 0 | shelter |
| Feni | 192 | 15 | 9 | 0 | shelter |
| Gaibandha | 174 | 20 | 2 | 0 | shelter |
| Gazipur | 939 | 89 | 14 | 0 | shelter |
| Gopalganj | 125 | 13 | 3 | 0 | shelter |
| Habiganj | 200 | 17 | 7 | 0 | shelter |
| Jamalpur | 226 | 32 | 11 | 0 | shelter |
| Jessore | 559 | 38 | 9 | 0 | shelter |
| Jhalokati | 62 | 4 | 2 | 0 | shelter |
| Jhenaidah | 238 | 14 | 4 | 0 | shelter |
| Joypurhat | 131 | 5 | 4 | 0 | shelter |
| Khagrachhari | 75 | 6 | 5 | 0 | shelter |
| Kushtia | 173 | 11 | 4 | 0 | shelter |
| Lakshmipur | 32 | 8 | 1 | 0 | shelter |
| Lalmonirhat | 207 | 9 | 8 | 0 | shelter |
| Madaripur | 126 | 18 | 3 | 0 | shelter |
| Magura | 78 | 10 | 0 | 0 | police/fire, shelter |
| Manikganj | 218 | 40 | 9 | 0 | shelter |
| Maulvibazar | 260 | 35 | 9 | 0 | shelter |
| Meherpur | 68 | 10 | 3 | 0 | shelter |
| Munshiganj | 318 | 34 | 4 | 0 | shelter |
| Mymensingh | 945 | 96 | 20 | 0 | shelter |
| Naogaon | 427 | 59 | 19 | 0 | shelter |
| Narail | 169 | 17 | 2 | 0 | shelter |
| Narayanganj | 613 | 7 | 11 | 0 | shelter |
| Narsingdi | 254 | 10 | 5 | 0 | shelter |
| Natore | 456 | 46 | 24 | 0 | shelter |
| Netrakona | 330 | 34 | 15 | 0 | shelter |
| Nilphamari | 345 | 50 | 7 | 0 | shelter |
| Noakhali | 205 | 15 | 4 | 0 | shelter |
| Pabna | 270 | 22 | 8 | 0 | shelter |
| Panchagarh | 268 | 25 | 8 | 0 | shelter |
| Pirojpur | 141 | 6 | 8 | 0 | shelter |
| Rajbari | 87 | 11 | 8 | 0 | shelter |
| Rajshahi | 572 | 69 | 27 | 0 | shelter |
| Rangamati | 135 | 7 | 8 | 0 | shelter |
| Rangpur | 731 | 127 | 13 | 0 | shelter |
| Shariatpur | 159 | 20 | 7 | 0 | shelter |
| Sherpur | 302 | 47 | 7 | 0 | shelter |
| Sirajganj | 251 | 27 | 5 | 0 | shelter |
| Sylhet | 845 | 51 | 18 | 0 | shelter |
| Tangail | 793 | 123 | 17 | 0 | shelter |
| Thakurgaon | 209 | 11 | 3 | 0 | shelter |

52 of 64 districts lack at least one of the three kinds; 52 have no shelter at all. Shelters are the thinnest: coastal and flood-prone districts need an official shelter list before this can be called complete.

## Upazilas (that have any place) with no hospital and no police/fire station in our data

- **Bagerhat**: (no upazila in the data)
- **Bandarban**: (no upazila in the data)
- **Barguna**: (no upazila in the data)
- **Barisal**: (no upazila in the data)
- **Bhola**: (no upazila in the data), Tazumuddin
- **Bogra**: (no upazila in the data)
- **Brahmanbaria**: Ashuganj, Bijoynagar, Kasba
- **Chandpur**: (no upazila in the data), Matlab Uttar
- **Chuadanga**: (no upazila in the data), Jiban Nagar
- **Comilla**: (no upazila in the data)
- **Cox's Bazar**: (no upazila in the data), Maheshkhali, Pekua
- **Dhaka**: Badda, Cantonment, Demra, Nawabganj
- **Dinajpur**: (no upazila in the data), Biral
- **Faridpur**: (no upazila in the data), Char Bhadrasan, Nagarkanda, Saltha
- **Feni**: Fulgazi
- **Gaibandha**: (no upazila in the data), Fulchhari
- **Gazipur**: (no upazila in the data), Kaliganj
- **Gopalganj**: (no upazila in the data)
- **Habiganj**: (no upazila in the data), Bahubal, Lakhai, Shayestaganj
- **Jamalpur**: (no upazila in the data)
- **Jessore**: (no upazila in the data), Sharsha
- **Jhalokati**: (no upazila in the data), Kathalia
- **Jhenaidah**: (no upazila in the data)
- **Khagrachhari**: Ramgarh
- **Kishoregonj**: (no upazila in the data), Itna
- **Kurigram**: (no upazila in the data), Phulbari, Rajarhat
- **Kushtia**: Bheramara, Kushtia Sadar, Mirpur
- **Lakshmipur**: (no upazila in the data), Ramgati
- **Madaripur**: (no upazila in the data)
- **Magura**: (no upazila in the data), Mohammadpur
- **Manikganj**: (no upazila in the data)
- **Meherpur**: (no upazila in the data), Mujib Nagar
- **Munshiganj**: (no upazila in the data)
- **Naogaon**: (no upazila in the data), Manda
- **Narail**: (no upazila in the data)
- **Narayanganj**: (no upazila in the data), Araihazar
- **Narsingdi**: (no upazila in the data)
- **Natore**: (no upazila in the data)
- **Netrakona**: (no upazila in the data), Purbadhala
- **Nilphamari**: (no upazila in the data)
- **Noakhali**: (no upazila in the data), Subarnachar
- **Pabna**: (no upazila in the data)
- **Panchagarh**: Tentulia
- **Patuakhali**: (no upazila in the data)
- **Pirojpur**: (no upazila in the data), Zianagar
- **Rajbari**: (no upazila in the data)
- **Rajshahi**: Bagha, Baghmara
- **Rangamati**: Barkal, Bilaychhari
- **Rangpur**: Pirgachha, Rangpur Sadar
- **Satkhira**: Assasuni, Debhata
- **Shariatpur**: (no upazila in the data)
- **Sherpur**: (no upazila in the data), Sreebardi
- **Sirajganj**: (no upazila in the data)
- **Sunamganj**: (no upazila in the data)
- **Sylhet**: Dakshin Surma, Osmaninagar
- **Tangail**: (no upazila in the data), Dhanbari
- **Thakurgaon**: (no upazila in the data), Pirganj

99 upazilas. For these the app shows the district-level official numbers and 999, never an invented place. Upazilas with no place of any kind in the data do not appear here at all.

## All districts

| District | Places | Hospitals/clinics | Police/fire | Shelters | Official | OpenStreetMap |
|---|---|---|---|---|---|---|
| Bagerhat | 404 | 86 | 7 | 10 | 21 | 383 |
| Bandarban | 83 | 8 | 11 | 0 | 3 | 80 |
| Barguna | 238 | 21 | 10 | 10 | 4 | 234 |
| Barisal | 401 | 29 | 17 | 0 | 21 | 380 |
| Bhola | 354 | 36 | 5 | 5 | 2 | 352 |
| Bogra | 1056 | 116 | 27 | 0 | 56 | 1000 |
| Brahmanbaria | 171 | 13 | 2 | 0 | 22 | 149 |
| Chandpur | 90 | 9 | 4 | 0 | 11 | 79 |
| Chapai Nababganj | 216 | 14 | 7 | 0 | 22 | 194 |
| Chittagong | 4192 | 249 | 89 | 8 | 119 | 4073 |
| Chuadanga | 68 | 4 | 6 | 0 | 14 | 54 |
| Comilla | 735 | 58 | 19 | 1 | 73 | 662 |
| Cox's Bazar | 588 | 74 | 11 | 3 | 27 | 561 |
| Dhaka | 10705 | 905 | 167 | 0 | 181 | 10524 |
| Dinajpur | 552 | 44 | 9 | 0 | 57 | 495 |
| Faridpur | 429 | 20 | 6 | 0 | 38 | 391 |
| Feni | 192 | 15 | 9 | 0 | 21 | 171 |
| Gaibandha | 174 | 20 | 2 | 0 | 11 | 163 |
| Gazipur | 939 | 89 | 14 | 0 | 60 | 879 |
| Gopalganj | 125 | 13 | 3 | 0 | 18 | 107 |
| Habiganj | 200 | 17 | 7 | 0 | 18 | 182 |
| Jamalpur | 226 | 32 | 11 | 0 | 17 | 209 |
| Jessore | 559 | 38 | 9 | 0 | 71 | 488 |
| Jhalokati | 62 | 4 | 2 | 0 | 5 | 57 |
| Jhenaidah | 238 | 14 | 4 | 0 | 28 | 210 |
| Joypurhat | 131 | 5 | 4 | 0 | 15 | 116 |
| Khagrachhari | 75 | 6 | 5 | 0 | 4 | 71 |
| Khulna | 573 | 101 | 33 | 2 | 30 | 543 |
| Kishoregonj | 283 | 39 | 11 | 1 | 15 | 268 |
| Kurigram | 212 | 34 | 5 | 3 | 15 | 197 |
| Kushtia | 173 | 11 | 4 | 0 | 33 | 140 |
| Lakshmipur | 32 | 8 | 1 | 0 | 8 | 24 |
| Lalmonirhat | 207 | 9 | 8 | 0 | 19 | 188 |
| Madaripur | 126 | 18 | 3 | 0 | 10 | 116 |
| Magura | 78 | 10 | 0 | 0 | 7 | 71 |
| Manikganj | 218 | 40 | 9 | 0 | 12 | 206 |
| Maulvibazar | 260 | 35 | 9 | 0 | 26 | 234 |
| Meherpur | 68 | 10 | 3 | 0 | 12 | 56 |
| Munshiganj | 318 | 34 | 4 | 0 | 16 | 302 |
| Mymensingh | 945 | 96 | 20 | 0 | 39 | 906 |
| Naogaon | 427 | 59 | 19 | 0 | 42 | 385 |
| Narail | 169 | 17 | 2 | 0 | 8 | 161 |
| Narayanganj | 613 | 7 | 11 | 0 | 51 | 562 |
| Narsingdi | 254 | 10 | 5 | 0 | 19 | 235 |
| Natore | 456 | 46 | 24 | 0 | 20 | 436 |
| Netrakona | 330 | 34 | 15 | 0 | 13 | 317 |
| Nilphamari | 345 | 50 | 7 | 0 | 28 | 317 |
| Noakhali | 205 | 15 | 4 | 0 | 14 | 191 |
| Pabna | 270 | 22 | 8 | 0 | 20 | 250 |
| Panchagarh | 268 | 25 | 8 | 0 | 15 | 253 |
| Patuakhali | 252 | 26 | 11 | 10 | 6 | 246 |
| Pirojpur | 141 | 6 | 8 | 0 | 5 | 136 |
| Rajbari | 87 | 11 | 8 | 0 | 7 | 80 |
| Rajshahi | 572 | 69 | 27 | 0 | 55 | 517 |
| Rangamati | 135 | 7 | 8 | 0 | 5 | 130 |
| Rangpur | 731 | 127 | 13 | 0 | 69 | 662 |
| Satkhira | 318 | 78 | 4 | 1 | 22 | 296 |
| Shariatpur | 159 | 20 | 7 | 0 | 4 | 155 |
| Sherpur | 302 | 47 | 7 | 0 | 7 | 295 |
| Sirajganj | 251 | 27 | 5 | 0 | 20 | 231 |
| Sunamganj | 155 | 27 | 3 | 1 | 4 | 151 |
| Sylhet | 845 | 51 | 18 | 0 | 58 | 787 |
| Tangail | 793 | 123 | 17 | 0 | 51 | 742 |
| Thakurgaon | 209 | 11 | 3 | 0 | 24 | 185 |
